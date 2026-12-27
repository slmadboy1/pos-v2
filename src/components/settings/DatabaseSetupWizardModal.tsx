import React, { useState, useEffect, useRef } from 'react';
import {
  Database,
  Server,
  Cloud,
  AlertTriangle,
  CheckCircle2,
  Lock,
  RefreshCw,
  ArrowRight,
  Upload,
  FileJson,
  ShieldCheck,
  Eye,
  EyeOff,
  UserCheck,
} from 'lucide-react';
import { DatabaseConfig } from '../../types';
import {
  activateServerBackend,
  fetchSystemCapabilities,
  fetchSystemSetupStatus,
  setupFirstSuperAdmin,
  SystemCapabilities,
  SystemSetupStatus,
} from '../../lib/mysqlAdapter';
import {
  reinitializeFirebaseFromConfig,
  setStoredClientFirebaseConfig,
} from '../../lib/firebase';

export interface AdminCreatedPayload {
  user: any;
  token?: string;
  autoLogin: boolean;
  rememberMe?: boolean;
  expiresAt?: number;
  message?: string;
}

interface DatabaseSetupWizardModalProps {
  isOpen: boolean;
  onComplete: (config: Partial<DatabaseConfig>) => void;
  onAdminCreated?: (payload: AdminCreatedPayload) => void;
  onGoToLogin?: () => void;
  mode?: 'auto' | 'backend_only' | 'create_admin';
  initialSetupStatus?: SystemSetupStatus | null;
  isConflict?: boolean;
  isInitialSetup?: boolean;
  allowCutover?: boolean;
}

const COMMON_PASSWORDS_CLIENT = new Set([
  'password',
  'password123',
  'password123456',
  'password12345678',
  '1234567890123456',
  '1234567890abcdef',
  'qwerty1234567890',
  'qwertyuiopasdfgh',
  'admin12345678901',
  'superadmin123456',
  'administrator123',
  'letmein123456789',
  'welcome123456789',
  'changeme12345678',
  'iloveyou12345678',
  'abc1234567890123',
  'passw0rd12345678',
  'raztpassword1234',
]);

function isSequentialPin(pin: string): boolean {
  if (pin.length < 4) return false;
  let asc = true;
  let desc = true;
  for (let i = 1; i < pin.length; i += 1) {
    const prev = pin.charCodeAt(i - 1);
    const curr = pin.charCodeAt(i);
    if (curr - prev !== 1) asc = false;
    if (prev - curr !== 1) desc = false;
  }
  return asc || desc;
}

function evaluateClientPin(pin: string): { valid: boolean; error?: string } {
  const p = pin.trim();
  if (!/^\d{6,}$/.test(p)) {
    return { valid: false, error: 'PIN must be at least 6 numeric digits.' };
  }
  if (/^(\d)\1+$/.test(p)) {
    return { valid: false, error: 'PIN cannot repeat the same digit.' };
  }
  if (isSequentialPin(p)) {
    return { valid: false, error: 'PIN cannot be sequential digits (such as 123456 or 654321).' };
  }
  return { valid: true };
}

function evaluatePasswordStrength(password: string): {
  score: number;
  label: string;
  barClass: string;
  valid: boolean;
  error?: string;
} {
  if (!password) {
    return { score: 0, label: 'Enter password', barClass: 'bg-slate-200', valid: false };
  }
  const lower = password.trim().toLowerCase();
  const uniqueChars = new Set(password).size;
  const isCommon =
    COMMON_PASSWORDS_CLIENT.has(lower) ||
    /^(password|admin|superadmin|razt|qwerty|letmein|welcome|changeme)\d*!*$/i.test(lower);

  if (password.length < 16) {
    return {
      score: Math.max(15, Math.min(40, Math.round((password.length / 16) * 45))),
      label: `Too short (${password.length}/16)`,
      barClass: 'bg-rose-500',
      valid: false,
      error: 'Password must be at least 16 characters long.',
    };
  }
  if (isCommon) {
    return {
      score: 25,
      label: 'Too common',
      barClass: 'bg-rose-500',
      valid: false,
      error: 'Choose a unique password rather than a common phrase.',
    };
  }
  if (uniqueChars < 6) {
    return {
      score: 30,
      label: 'Too repetitive',
      barClass: 'bg-amber-500',
      valid: false,
      error: 'Password must include more character variety.',
    };
  }

  let bonus = 0;
  if (/[a-z]/.test(password)) bonus += 1;
  if (/[A-Z]/.test(password)) bonus += 1;
  if (/\d/.test(password)) bonus += 1;
  if (/[^a-zA-Z0-9]/.test(password)) bonus += 1;
  if (password.length >= 20) bonus += 1;

  if (bonus >= 4) {
    return { score: 100, label: 'Strong', barClass: 'bg-emerald-500', valid: true };
  }
  if (bonus >= 2) {
    return { score: 75, label: 'Good', barClass: 'bg-indigo-500', valid: true };
  }
  return { score: 60, label: 'Acceptable', barClass: 'bg-amber-500', valid: true };
}

export interface ValidatedFirebaseJson {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId?: string;
  firestoreDatabaseId: string;
}

export function parseAndValidateFirebaseJson(rawText: string): {
  valid: boolean;
  config?: ValidatedFirebaseJson;
  error?: string;
} {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Upload or paste a Firebase configuration JSON object.' };
  }
  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { valid: false, error: 'Invalid JSON syntax. Please paste valid Firebase JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'Firebase configuration must be a JSON object.' };
  }

  const projectId = String(parsed.projectId || '').trim();
  const apiKey = String(parsed.apiKey || '').trim();
  const authDomain = String(parsed.authDomain || '').trim();
  const appId = String(parsed.appId || '').trim();
  const storageBucket = String(parsed.storageBucket || '').trim();
  const messagingSenderId = String(parsed.messagingSenderId || '').trim();
  const measurementId = String(parsed.measurementId || '').trim();
  const firestoreDatabaseId = String(parsed.firestoreDatabaseId || '(default)').trim() || '(default)';

  const isPlaceholder = (v: string) => {
    const low = v.toLowerCase();
    return (
      !low ||
      low === 'remixed-project-id' ||
      low.includes('placeholder') ||
      low.includes('your-project') ||
      low.includes('your_api_key')
    );
  };

  if (!projectId || isPlaceholder(projectId) || !/^[a-z][a-z0-9-]{3,62}$/.test(projectId)) {
    return {
      valid: false,
      error: 'Valid Firebase "projectId" is required in the configuration JSON.',
    };
  }
  if (!apiKey || apiKey.length < 10 || isPlaceholder(apiKey)) {
    return {
      valid: false,
      error: 'Valid Firebase "apiKey" is required in the configuration JSON.',
    };
  }
  if (!authDomain || !authDomain.includes('.') || isPlaceholder(authDomain)) {
    return {
      valid: false,
      error: 'Valid Firebase "authDomain" is required in the configuration JSON.',
    };
  }
  if (!appId || !appId.includes(':') || isPlaceholder(appId)) {
    return {
      valid: false,
      error: 'Valid Firebase "appId" is required in the configuration JSON.',
    };
  }

  return {
    valid: true,
    config: {
      apiKey,
      authDomain,
      projectId,
      storageBucket,
      messagingSenderId,
      appId,
      ...(measurementId ? { measurementId } : {}),
      firestoreDatabaseId,
    },
  };
}

export const DatabaseSetupWizardModal: React.FC<DatabaseSetupWizardModalProps> = ({
  isOpen,
  onComplete,
  onAdminCreated,
  onGoToLogin,
  mode = 'auto',
  initialSetupStatus = null,
  isConflict = false,
  allowCutover = false,
}) => {
  const [step, setStep] = useState<'backend' | 'create_admin' | 'done' | 'recovery'>(
    mode === 'create_admin' ? 'create_admin' : 'backend'
  );
  const [selectedProvider, setSelectedProvider] = useState<'firestore' | 'mysql'>('firestore');

  // Self-hosted MySQL form state: strictly empty by default (no localhost/root defaults; never stored in localStorage)
  const [host, setHost] = useState('');
  const [port, setPort] = useState(3306);
  const [databaseName, setDatabaseName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [sslMode, setSslMode] = useState(true);
  const [bootstrapSecret, setBootstrapSecret] = useState('');

  // Firebase JSON upload / paste state
  const [firebaseJsonText, setFirebaseJsonText] = useState('');
  const [firebaseJsonName, setFirebaseJsonName] = useState<string | null>(null);
  const [firebaseJsonPreview, setFirebaseJsonPreview] = useState<ValidatedFirebaseJson | null>(null);
  const [showReplaceForm, setShowReplaceForm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);

  // Step 2: Readiness & Create Super Admin state
  const [setupStatus, setSetupStatus] = useState<SystemSetupStatus | null>(initialSetupStatus);
  const [checkingReadiness, setCheckingReadiness] = useState(false);
  const [adminFullName, setAdminFullName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [adminConfirmPin, setAdminConfirmPin] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<AdminCreatedPayload | null>(null);

  const runReadinessCheck = async () => {
    setCheckingReadiness(true);
    setAdminError(null);
    const status = await fetchSystemSetupStatus();
    setSetupStatus(status);
    setCheckingReadiness(false);
    if (
      status.status === 'partially_initialized' ||
      status.status === 'config_error'
    ) {
      setStep('recovery');
    } else if (status.status === 'initialized') {
      onComplete({ activeProvider: status.provider || selectedProvider });
    }
    return status;
  };

  useEffect(() => {
    if (!isOpen) return;
    fetchSystemCapabilities(true).then((caps) => {
      if (caps) {
        setCapabilities(caps);
        if (caps.effectiveAuthoritativeBackend) {
          setSelectedProvider(caps.effectiveAuthoritativeBackend);
        } else if (caps.mysqlServerConfigured && !caps.firebaseConfigured) {
          setSelectedProvider('mysql');
        } else if (caps.firebaseConfigured && !caps.mysqlServerConfigured) {
          setSelectedProvider('firestore');
        }
      }
    });
    if (mode === 'create_admin') {
      setStep('create_admin');
      if (
        initialSetupStatus?.status === 'partially_initialized' ||
        initialSetupStatus?.status === 'config_error'
      ) {
        setSetupStatus(initialSetupStatus);
        setStep('recovery');
      } else {
        void runReadinessCheck();
      }
    } else {
      setStep('backend');
    }
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const isSelfHostedEnabled = Boolean(capabilities?.selfHostedDbConfigEnabled);
  const mysqlServerReady = Boolean(capabilities?.mysqlServerConfigured);
  const isFirstRunSetup = Boolean(
    capabilities?.setupRequired ||
      (!capabilities?.persistedAuthoritativeBackend && !capabilities?.firebaseConfigured && !mysqlServerReady)
  );
  const showMysqlCredentialForm = !mysqlServerReady && (isSelfHostedEnabled || isFirstRunSetup);
  const effectiveConflict = Boolean(isConflict || capabilities?.conflict);
  const passwordStrength = evaluatePasswordStrength(adminPassword);
  const readiness = setupStatus?.readiness;
  const allReady = Boolean(
    setupStatus?.status === 'fresh_install' &&
      readiness?.backendReachable &&
      readiness?.authoritativeBackendSelected &&
      readiness?.databaseReachable &&
      readiness?.databaseInitialized &&
      readiness?.authServiceAvailable &&
      readiness?.credentialWriterAvailable &&
      readiness?.sessionServiceAvailable
  );

  const handleFirebaseJsonChange = (text: string) => {
    setFirebaseJsonText(text);
    const check = parseAndValidateFirebaseJson(text);
    setFirebaseJsonPreview(check.valid && check.config ? check.config : null);
    if (testResult) setTestResult(null);
  };

  const handleFirebaseFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setFirebaseJsonName(file.name);
      setShowReplaceForm(true);
      handleFirebaseJsonChange(content);
      const check = parseAndValidateFirebaseJson(content);
      if (!check.valid) {
        setTestResult({
          success: false,
          message: check.error || 'Uploaded JSON file failed Firebase field validation.',
        });
      }
    } catch {
      setTestResult({
        success: false,
        message: 'Could not read the selected Firebase JSON file.',
      });
    }
  };

  const handleTestAndSave = async () => {
    setTesting(true);
    setTestResult(null);

    if (selectedProvider === 'mysql') {
      if (!showMysqlCredentialForm && !mysqlServerReady) {
        setTesting(false);
        setTestResult({
          success: false,
          message:
            'MySQL server credentials are not configured on the server and ERP_SELF_HOSTED_DB_CONFIG is disabled. Configure MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE in server environment variables.',
        });
        return;
      }

      const parsedPort = Number(port);
      if (
        showMysqlCredentialForm &&
        (!host.trim() ||
          !databaseName.trim() ||
          !username.trim() ||
          !Number.isInteger(parsedPort) ||
          parsedPort < 1 ||
          parsedPort > 65535)
      ) {
        setTesting(false);
        setTestResult({
          success: false,
          message: 'Please provide MySQL host, valid port (1–65535), database name, and username.',
        });
        return;
      }

      const activationRes = await activateServerBackend({
        provider: 'mysql',
        ...(showMysqlCredentialForm
          ? {
              config: {
                activeProvider: 'mysql',
                host: host.trim(),
                port: parsedPort,
                databaseName: databaseName.trim(),
                username: username.trim(),
                password,
                sslMode,
              },
              bootstrapSecret: bootstrapSecret.trim() || undefined,
            }
          : {}),
        confirmCutover: allowCutover,
      });

      setTesting(false);
      // Immediately clear sensitive secret fields from component memory on completion
      setPassword('');
      setBootstrapSecret('');

      if (activationRes.capabilities) {
        setCapabilities(activationRes.capabilities);
      }

      if (activationRes.success) {
        if (activationRes.dbExists === false) {
          setTestResult({
            success: false,
            message: `Connected to MySQL server, but database "${databaseName.trim()}" does not exist yet (or your user lacks access). Create that database in MySQL first, then retry.`,
          });
          return;
        }
        setTestResult({
          success: true,
          message: 'MySQL connection verified and activated.',
        });
        if (mode === 'backend_only') {
          setTimeout(() => {
            onComplete({ activeProvider: 'mysql' });
          }, 600);
          return;
        }
        const status = await runReadinessCheck();
        if (status.status === 'fresh_install') {
          setStep('create_admin');
        } else if (status.status === 'initialized') {
          onComplete({ activeProvider: 'mysql' });
        } else if (status.status === 'partially_initialized' || status.status === 'config_error') {
          setStep('recovery');
        } else {
          setTestResult({
            success: false,
            message: status.message || 'Database activated, but setup readiness could not be confirmed.',
          });
        }
      } else {
        setTestResult({
          success: false,
          message:
            activationRes.error ||
            'Could not validate or activate MySQL server. Check server configuration and credentials.',
        });
      }
      return;
    }

    // Selected provider: Firestore
    const hasUserProvidedJson = Boolean(firebaseJsonText.trim());
    let candidateFirebaseCfg: ValidatedFirebaseJson | undefined;
    if (hasUserProvidedJson || !capabilities?.firebaseConfigured) {
      const parsedCheck = parseAndValidateFirebaseJson(firebaseJsonText);
      if (!parsedCheck.valid || !parsedCheck.config) {
        setTesting(false);
        setTestResult({
          success: false,
          message: parsedCheck.error || 'Valid Firebase configuration JSON is required.',
        });
        return;
      }
      candidateFirebaseCfg = parsedCheck.config;
    }

    if (capabilities?.isStaticClientDeployment) {
      setTesting(false);
      setTestResult({
        success: false,
        message:
          'Backend server is not reachable. Connect your Node/Express server (or set API_ORIGIN on Cloudflare Pages) before activating Cloud Firestore and creating a Super Admin.',
      });
      return;
    }

    const activateFs = await activateServerBackend({
      provider: 'firestore',
      ...(candidateFirebaseCfg ? { firebaseConfig: candidateFirebaseCfg } : {}),
      ...(bootstrapSecret.trim() ? { bootstrapSecret: bootstrapSecret.trim() } : {}),
      confirmCutover: allowCutover,
    });
    setTesting(false);

    if (!activateFs.success) {
      setTestResult({
        success: false,
        message:
          activateFs.error ||
          'Failed to validate and activate Cloud Firestore. No configuration changes were saved.',
      });
      return;
    }

    if (activateFs.capabilities) {
      setCapabilities(activateFs.capabilities);
    }

    if (candidateFirebaseCfg) {
      setStoredClientFirebaseConfig(candidateFirebaseCfg);
      const initOk = reinitializeFirebaseFromConfig(candidateFirebaseCfg);
      if (!initOk) {
        setTestResult({
          success: false,
          message:
            'Server verified Firestore, but the browser could not initialize the Firebase SDK. Please refresh and retry.',
        });
        return;
      }
    }

    setTestResult({
      success: true,
      message: 'Cloud Firestore connected and verified.',
    });
    if (mode === 'backend_only') {
      setTimeout(() => {
        onComplete({ activeProvider: 'firestore' });
      }, 600);
      return;
    }
    const status = await runReadinessCheck();
    if (status.status === 'fresh_install') {
      setStep('create_admin');
    } else if (status.status === 'initialized') {
      onComplete({ activeProvider: 'firestore' });
    } else if (status.status === 'partially_initialized' || status.status === 'config_error') {
      setStep('recovery');
    } else {
      setTestResult({
        success: false,
        message: status.message || 'Cloud Firestore activated, but setup readiness could not be confirmed.',
      });
    }
  };

  const handleCreateFirstAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingAdmin) return;
    setAdminError(null);

    if (!allReady) {
      setAdminError('Please wait until all system readiness checks pass before creating your Super Admin.');
      return;
    }
    const cleanName = adminFullName.trim();
    const cleanUser = adminUsername.trim().toLowerCase();
    const cleanEmail = adminEmail.trim();
    if (cleanName.length < 2) {
      setAdminError('Please enter your Full Name.');
      return;
    }
    if (!/^[a-zA-Z0-9._-]{3,64}$/.test(cleanUser)) {
      setAdminError('Username must be 3–64 characters using letters, numbers, dots, underscores, or hyphens.');
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAdminError('Please enter a valid email address.');
      return;
    }
    if (!passwordStrength.valid) {
      setAdminError(passwordStrength.error || 'Please choose a stronger password (minimum 16 characters).');
      return;
    }
    if (adminPassword !== adminConfirmPassword) {
      setAdminError('Password and Confirm Password do not match.');
      return;
    }
    const pinCheck = evaluateClientPin(adminPin);
    if (!pinCheck.valid) {
      setAdminError(pinCheck.error || 'Please enter a stronger 6+ digit PIN.');
      return;
    }
    if (adminPin !== adminConfirmPin) {
      setAdminError('PIN and Confirm PIN do not match.');
      return;
    }

    setCreatingAdmin(true);
    try {
      const res = await setupFirstSuperAdmin({
        fullName: cleanName,
        username: cleanUser,
        email: cleanEmail || undefined,
        password: adminPassword,
        confirmPassword: adminConfirmPassword,
        pin: adminPin,
        confirmPin: adminConfirmPin,
      });

      if (!res.success || !res.committed || res.verified === false) {
        setAdminError(
          res.error ||
            'Unable to create Super Admin. Your setup has not been completed. Please check the database connection and try again.'
        );
        return;
      }

      // Clear sensitive inputs immediately after confirmed commit
      setAdminPassword('');
      setAdminConfirmPassword('');
      setAdminPin('');
      setAdminConfirmPin('');

      const payload: AdminCreatedPayload = {
        user: res.user,
        token: res.token,
        autoLogin: Boolean(res.autoLogin),
        rememberMe: Boolean(res.rememberMe),
        expiresAt: res.expiresAt,
        message: res.message,
      };
      setCreatedResult(payload);
      setStep('done');
    } finally {
      setCreatingAdmin(false);
    }
  };

  if (step === 'recovery') {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
          <div className="bg-gradient-to-r from-rose-950 via-slate-900 to-slate-900 p-6 text-white">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-rose-500/20 border border-rose-400/40 rounded-xl text-rose-300">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Setup Recovery Required</h2>
                <p className="text-xs text-slate-300">
                  Fresh setup was stopped to protect existing or incomplete data.
                </p>
              </div>
            </div>
          </div>
          <div className="p-6 space-y-4 text-xs text-slate-700">
            <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-900 leading-relaxed">
              {setupStatus?.message ||
                'This deployment cannot run first-time installation because the database configuration is invalid or the database is partially initialized.'}
            </div>
            {setupStatus?.code && (
              <div className="text-[11px] text-slate-500 font-mono">
                Diagnostic code: {setupStatus.code}
              </div>
            )}
            <p className="text-slate-600 leading-relaxed">
              No changes were written. Ask your administrator to verify the database connection and existing records, then retry.
            </p>
          </div>
          <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={checkingReadiness}
              onClick={() => void runReadinessCheck()}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingReadiness ? 'animate-spin' : ''}`} />
              <span>Retry Check</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'done' && createdResult) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
          <div className="bg-gradient-to-r from-emerald-900 via-slate-900 to-slate-900 p-6 text-white">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-500/20 border border-emerald-400/40 rounded-xl text-emerald-300">
                <UserCheck className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold">Super Admin Created</h2>
                <p className="text-xs text-slate-300">
                  Your RAZT installation is ready to use.
                </p>
              </div>
            </div>
          </div>
          <div className="p-6 space-y-4 text-xs text-slate-700">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 text-[11px] text-slate-700">
              <div className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /><span>Super Admin created</span></div>
              <div className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /><span>Database &amp; credentials verified</span></div>
              <div className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" /><span>Installation secured (first-time setup disabled)</span></div>
            </div>
            {createdResult.autoLogin ? (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 leading-relaxed flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  Your Super Admin account (<strong className="font-semibold">{createdResult.user?.username}</strong>) is verified and you are signed in securely.
                </div>
              </div>
            ) : (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 leading-relaxed flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  {createdResult.message ||
                    'Super Admin was created successfully, but automatic login could not be completed. Please log in manually.'}
                </div>
              </div>
            )}
          </div>
          <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-end">
            {createdResult.autoLogin ? (
              <button
                type="button"
                onClick={() => {
                  if (onAdminCreated) {
                    onAdminCreated(createdResult);
                  } else {
                    onComplete({ activeProvider: setupStatus?.provider || selectedProvider });
                  }
                }}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 cursor-pointer"
              >
                <span>Continue to RAZT</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (onGoToLogin) {
                    onGoToLogin();
                  } else {
                    onComplete({ activeProvider: setupStatus?.provider || selectedProvider });
                  }
                }}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 cursor-pointer"
              >
                <span>Continue to Login</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (step === 'create_admin') {
    const readinessItems = [
      { label: 'Backend server reachable', ok: Boolean(readiness?.backendReachable) },
      { label: 'Database connected & ready', ok: Boolean(readiness?.databaseReachable && readiness?.databaseInitialized) },
      { label: 'Security & sign-in service ready', ok: Boolean(readiness?.authServiceAvailable && readiness?.credentialWriterAvailable) },
      { label: 'Session service ready', ok: Boolean(readiness?.sessionServiceAvailable) },
    ];

    return (
      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden">
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 text-white space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-600/30 border border-indigo-500/40 rounded-xl text-indigo-300">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Create Your Super Admin</h2>
                  <p className="text-xs text-slate-300">
                    Step 2 of 2 — Set up the primary administrator account for this fresh RAZT installation.
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-indigo-200 whitespace-nowrap">
                {setupStatus?.provider === 'mysql' ? 'MySQL Ready' : 'Firestore Ready'}
              </span>
            </div>
          </div>

          <form onSubmit={handleCreateFirstAdmin}>
            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto text-xs">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">System Readiness</span>
                  <button
                    type="button"
                    disabled={checkingReadiness}
                    onClick={() => void runReadinessCheck()}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${checkingReadiness ? 'animate-spin' : ''}`} />
                    <span>Recheck</span>
                  </button>
                </div>
                {allReady && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex flex-wrap items-center gap-x-4 gap-y-1 font-medium">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Database: Connected
                    </span>
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Authoritative backend: {setupStatus?.provider === 'mysql' ? 'MySQL' : 'Firestore'}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {readinessItems.map((item) => (
                    <div key={item.label} className="flex items-center gap-2 text-[11px]">
                      {item.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      )}
                      <span className={item.ok ? 'text-slate-700' : 'text-amber-800'}>
                        {item.label}
                      </span>
                    </div>
                  ))}
                </div>
                {!checkingReadiness && setupStatus?.status === 'backend_unavailable' && (
                  <p className="text-[11px] text-rose-700 pt-1">
                    {setupStatus.message || 'Unable to verify database readiness. Please recheck.'}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder="e.g. Ayesha Khan"
                    autoComplete="name"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Username *</label>
                  <input
                    type="text"
                    required
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    placeholder="e.g. owner"
                    autoComplete="username"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Email</label>
                <input
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="owner@company.com"
                  autoComplete="email"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Password *</label>
                  <div className="relative">
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      required
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Minimum 16 characters"
                      autoComplete="new-password"
                      className="w-full px-3 py-2 pr-9 bg-white border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword((v) => !v)}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    >
                      {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    <div className="h-1.5 w-full bg-slate-200 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-200 ${passwordStrength.barClass}`}
                        style={{ width: `${passwordStrength.score}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>{passwordStrength.label}</span>
                      <span>Min 16 characters</span>
                    </div>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Confirm Password *</label>
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    value={adminConfirmPassword}
                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Security PIN *</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="6+ digits (no 123456 or 111111)"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono tracking-widest text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Confirm PIN *</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    required
                    value={adminConfirmPin}
                    onChange={(e) => setAdminConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="Re-enter PIN"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono tracking-widest text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="p-3 bg-indigo-50/70 border border-indigo-100 rounded-xl flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-indigo-950">
                <span><strong>Role:</strong> <code className="font-mono">super_admin</code> (fixed)</span>
                <span><strong>Location:</strong> All Branches</span>
                <span><strong>Active:</strong> Yes</span>
              </div>

              {adminError && (
                <div className="p-3 rounded-xl text-xs font-medium bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{adminError}</span>
                </div>
              )}
            </div>

            <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-between">
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-slate-400" />
                <span>Encrypted on the server before confirmation</span>
              </div>

              <button
                type="submit"
                disabled={creatingAdmin || checkingReadiness || !allReady}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {creatingAdmin ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Creating Super Admin...</span>
                  </>
                ) : (
                  <>
                    <span>Create Super Admin</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 text-white space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-600/30 border border-indigo-500/40 rounded-xl text-indigo-400">
              <Database className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">
                {effectiveConflict
                  ? 'Authoritative Backend Conflict Resolution'
                  : 'ERP Database Setup & Authority Wizard'}
              </h2>
              <p className="text-xs text-slate-300">
                {effectiveConflict
                  ? 'Both Firebase and MySQL configurations were detected. Explicitly select one authoritative backend.'
                  : 'Step 1 of 2 — Connect and verify the database for this RAZT installation.'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">
          {effectiveConflict && (
            <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3 text-xs text-amber-900">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-bold block mb-0.5">Dual Configuration Detected</span>
                To maintain strict single-database isolation and prevent dual-writing, you must explicitly activate either Cloud Firestore or MySQL as the sole authoritative ERP backend.
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => {
                setSelectedProvider('firestore');
                setTestResult(null);
              }}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                selectedProvider === 'firestore'
                  ? 'bg-indigo-50/80 border-indigo-600 ring-2 ring-indigo-600/20 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg">
                  <Cloud className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                    capabilities?.firebaseConfigured
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {capabilities?.firebaseConfigured ? 'Detected' : 'JSON Required'}
                </span>
              </div>
              <div>
                <div className="font-bold text-slate-900 text-sm">Google Firestore</div>
                <div className="text-[11px] text-slate-500">NoSQL Document Store & Auth</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedProvider('mysql');
                setTestResult(null);
              }}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer space-y-2 ${
                selectedProvider === 'mysql'
                  ? 'bg-indigo-50/80 border-indigo-600 ring-2 ring-indigo-600/20 shadow-xs'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="p-2 bg-indigo-100 text-indigo-700 rounded-lg">
                  <Server className="w-5 h-5" />
                </div>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                    mysqlServerReady
                      ? 'bg-emerald-100 text-emerald-800'
                      : isSelfHostedEnabled
                      ? 'bg-indigo-100 text-indigo-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {mysqlServerReady
                    ? 'Server Env Ready'
                    : isSelfHostedEnabled
                    ? 'Self-Hosted Ready'
                    : 'Server Env Unset'}
                </span>
              </div>
              <div>
                <div className="font-bold text-slate-900 text-sm">MySQL 8.x / InnoDB</div>
                <div className="text-[11px] text-slate-500">Relational ACID ERP Engine</div>
              </div>
            </button>
          </div>

          {selectedProvider === 'firestore' && !capabilities?.firebaseConfigured && (
            <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-900 flex items-center gap-1.5">
                  <FileJson className="w-4 h-4 text-indigo-600" />
                  <span>Upload or Paste Firebase Configuration JSON</span>
                </span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{firebaseJsonName ? 'Replace .json File' : 'Upload .json File'}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFirebaseFileUpload}
                  className="hidden"
                />
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Paste your Firebase Web App config JSON (including <code className="font-mono">projectId</code>,{' '}
                <code className="font-mono">apiKey</code>, <code className="font-mono">authDomain</code>, and{' '}
                <code className="font-mono">appId</code>) or upload <code className="font-mono">firebase-applet-config.json</code>.
              </p>

              <textarea
                rows={6}
                value={firebaseJsonText}
                onChange={(e) => handleFirebaseJsonChange(e.target.value)}
                placeholder={`{\n  "apiKey": "AIzaSy...",\n  "authDomain": "your-project.firebaseapp.com",\n  "projectId": "your-project-id",\n  "storageBucket": "your-project.firebasestorage.app",\n  "messagingSenderId": "123456789",\n  "appId": "1:123456789:web:abcdef",\n  "firestoreDatabaseId": "(default)"\n}`}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-[11px] text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
              />

              {firebaseJsonPreview && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-center justify-between">
                  <div>
                    <span className="font-bold">Validated JSON:</span>{' '}
                    <span className="font-mono">{firebaseJsonPreview.projectId}</span> ({firebaseJsonPreview.firestoreDatabaseId})
                  </div>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                </div>
              )}
            </div>
          )}

          {selectedProvider === 'firestore' && capabilities?.firebaseConfigured && (
            <div className="space-y-3">
              <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs text-emerald-900 flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <span className="font-bold block">Firebase Configuration Detected</span>
                    Current deployment has an active Firebase configuration file.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReplaceForm((prev) => !prev)}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg text-[11px] font-semibold text-emerald-800 shrink-0 cursor-pointer"
                >
                  {showReplaceForm ? 'Keep Current Config' : 'Replace / Upload New Config'}
                </button>
              </div>

              {showReplaceForm && (
                <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <FileJson className="w-4 h-4 text-indigo-600" />
                      <span>Upload or Paste Replacement Firebase JSON</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-[11px] font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{firebaseJsonName ? 'Replace .json File' : 'Upload .json File'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleFirebaseFileUpload}
                      className="hidden"
                    />
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Providing a new configuration here will replace <code className="font-mono">firebase-applet-config.json</code> in the project.
                  </p>

                  <textarea
                    rows={6}
                    value={firebaseJsonText}
                    onChange={(e) => handleFirebaseJsonChange(e.target.value)}
                    placeholder={`{\n  "apiKey": "AIzaSy...",\n  "authDomain": "your-project.firebaseapp.com",\n  "projectId": "your-project-id",\n  "storageBucket": "your-project.firebasestorage.app",\n  "messagingSenderId": "123456789",\n  "appId": "1:123456789:web:abcdef",\n  "firestoreDatabaseId": "(default)"\n}`}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-[11px] text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />

                  {firebaseJsonPreview && (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-center justify-between">
                      <div>
                        <span className="font-bold">Replacement Target:</span>{' '}
                        <span className="font-mono">{firebaseJsonPreview.projectId}</span> ({firebaseJsonPreview.firestoreDatabaseId})
                      </div>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {selectedProvider === 'mysql' && !showMysqlCredentialForm && (
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Server-Owned MySQL Configuration</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold">
                  {mysqlServerReady ? 'MYSQL_* Env Ready' : 'ERP_SELF_HOSTED_DB_CONFIG=false'}
                </span>
              </div>
              {mysqlServerReady ? (
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Server-side <code className="font-mono bg-white px-1 rounded">MYSQL_*</code> credentials are present. Clicking activate below will verify live MySQL connectivity directly from the server without exposing credentials to the browser.
                </p>
              ) : (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
                  Browser-supplied MySQL credentials are disabled on an already-configured server. Configure{' '}
                  <code className="font-mono">MYSQL_HOST</code>, <code className="font-mono">MYSQL_USER</code>,{' '}
                  <code className="font-mono">MYSQL_PASSWORD</code>, and <code className="font-mono">MYSQL_DATABASE</code>{' '}
                  on the server (or set <code className="font-mono">ERP_SELF_HOSTED_DB_CONFIG=true</code>).
                </p>
              )}
            </div>
          )}

          {selectedProvider === 'mysql' && showMysqlCredentialForm && (
            <div className="space-y-4 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800 uppercase tracking-wide">
                  MySQL Connection Details
                </span>
                <span className="text-[10px] text-indigo-700 font-medium">
                  Validated &amp; encrypted on server (never saved in browser)
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Host / Endpoint *</label>
                  <input
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="e.g. db.example.com"
                    autoComplete="off"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Port *</label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value))}
                    placeholder="3306"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Database Name *</label>
                  <input
                    type="text"
                    value={databaseName}
                    onChange={(e) => setDatabaseName(e.target.value)}
                    placeholder="e.g. textile_pos_erp"
                    autoComplete="off"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">Username *</label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. erp_service_user"
                    autoComplete="off"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Password <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Leave blank if no password is set"
                    autoComplete="new-password"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 block mb-1">
                    Bootstrap Setup Secret
                  </label>
                  <input
                    type="password"
                    value={bootstrapSecret}
                    onChange={(e) => setBootstrapSecret(e.target.value)}
                    placeholder={
                      capabilities?.bootstrapEnabled
                        ? 'Required (bootstrap lock enabled)'
                        : 'Optional for first-time install'
                    }
                    autoComplete="off"
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={sslMode}
                  onChange={(e) => setSslMode(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-[11px] text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">Use TLS / SSL encryption</span>{' '}
                  (recommended; production always enforces verified TLS unless overridden on the server with{' '}
                  <code className="font-mono bg-white px-1 rounded">MYSQL_SSL=false</code>).
                </span>
              </label>

              {(capabilities?.encryptionKeyConfigured === false ||
                (isSelfHostedEnabled && capabilities?.selfHostedEncryptionConfigured === false)) && (
                <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg text-[11px] text-amber-900 leading-relaxed">
                  Server encryption key is not configured yet. Set{' '}
                  <code className="font-mono bg-white px-1 rounded">ERP_CREDENTIAL_ENCRYPTION_KEY</code>{' '}
                  (32+ chars) or <code className="font-mono bg-white px-1 rounded">ERP_CREDENTIAL_KEY_FILE</code>{' '}
                  in the server environment so your MySQL credentials can be encrypted safely before saving.
                </div>
              )}
            </div>
          )}

          {testResult && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2.5 ${
                testResult.success
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border border-rose-200 text-rose-900'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="leading-relaxed">{testResult.message}</div>
            </div>
          )}
        </div>

        <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex items-center justify-between">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-slate-400" />
            <span>Server-Enforced Single-Database Authority</span>
          </div>

          <button
            type="button"
            disabled={
              testing ||
              (selectedProvider === 'mysql' && !showMysqlCredentialForm && !mysqlServerReady)
            }
            onClick={handleTestAndSave}
            className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
          >
            {testing ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>Validating & Locking...</span>
              </>
            ) : (
              <>
                <span>Validate & Activate Authoritative Engine</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

import { FabricItem, StorefrontVisitorSession } from '../types';

export type WebsiteAnalyticsRange = 'today' | '7d' | '30d' | 'all';

export interface ProductEngagementSummary {
  fabricId: string;
  fabricCode: string;
  fabricName: string;
  category: string;
  views: number;
  durationSeconds: number;
  avgViewDurationSec: number;
  inquiries: number;
  lastViewedAt: string | null;
  totalStock: number;
  retailPrice: number;
  isInCatalog: boolean;
}

export interface CategoryInterestStat {
  category: string;
  sessionsCount: number;
  productViewsCount: number;
}

export interface SearchQueryStat {
  query: string;
  count: number;
}

export interface CustomerSearchInsight {
  query: string;
  count: number;
  matchingProductsCount: number;
  hasCatalogMatch: boolean;
  lastSearchedAt: string | null;
}

export interface DailyTrafficPoint {
  dateKey: string;
  label: string;
  sessions: number;
  uniqueVisitors: number;
  productViews: number;
  avgDurationSec: number;
}

export interface DeviceBreakdownStat {
  desktop: number;
  mobile: number;
  tablet: number;
  total: number;
}

export interface WebsiteAnalyticsReport {
  range: WebsiteAnalyticsRange;
  totalSessions: number;
  uniqueVisitors: number;
  returningVisitors: number;
  returningRatePercent: number;
  totalTimeSpentSec: number;
  avgSessionDurationSec: number;
  totalProductViews: number;
  totalInquiries: number;
  staffPreviewSessionsExcluded: number;
  mostViewedProduct: ProductEngagementSummary | null;
  longestViewedProduct: ProductEngagementSummary | null;
  leastViewedActiveProduct: ProductEngagementSummary | null;
  leastViewedCatalogProduct: ProductEngagementSummary | null;
  zeroViewProductsCount: number;
  productRankings: ProductEngagementSummary[];
  zeroViewProducts: ProductEngagementSummary[];
  topCategories: CategoryInterestStat[];
  topSearches: SearchQueryStat[];
  customerSearchInsights: CustomerSearchInsight[];
  totalSearchEvents: number;
  uniqueSearchTermsCount: number;
  unmatchedSearchTermsCount: number;
  deviceBreakdown: DeviceBreakdownStat;
  dailyTraffic: DailyTrafficPoint[];
  recentSessions: StorefrontVisitorSession[];
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (safe < 60) {
    return `${safe}s`;
  }
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function detectDeviceType(viewportWidth?: number): 'mobile' | 'tablet' | 'desktop' {
  const width =
    typeof viewportWidth === 'number'
      ? viewportWidth
      : typeof window !== 'undefined'
      ? window.innerWidth
      : 1280;

  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
}

function getLocalDateKey(dateInput: Date): string {
  const y = dateInput.getFullYear();
  const m = String(dateInput.getMonth() + 1).padStart(2, '0');
  const d = String(dateInput.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isSessionInRange(
  startedAtIso: string,
  range: WebsiteAnalyticsRange,
  now: Date = new Date()
): boolean {
  if (range === 'all') return true;
  const parsed = new Date(startedAtIso);
  if (Number.isNaN(parsed.getTime())) return false;

  if (range === 'today') {
    return getLocalDateKey(parsed) === getLocalDateKey(now);
  }

  const days = range === '7d' ? 7 : 30;
  const startOfWindow = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  return parsed.getTime() >= startOfWindow.getTime();
}

export function aggregateWebsiteAnalytics(params: {
  sessions: StorefrontVisitorSession[];
  fabrics: FabricItem[];
  range: WebsiteAnalyticsRange;
  includeStaffPreviews?: boolean;
  now?: Date;
}): WebsiteAnalyticsReport {
  const { sessions, fabrics, range, includeStaffPreviews = false, now = new Date() } = params;

  const rangeSessions = (sessions || []).filter(
    (s) => s && s.id && isSessionInRange(s.startedAt, range, now)
  );

  const staffPreviewSessionsExcluded = includeStaffPreviews
    ? 0
    : rangeSessions.filter((s) => s.isStaffPreview).length;

  const filteredSessions = includeStaffPreviews
    ? rangeSessions
    : rangeSessions.filter((s) => !s.isStaffPreview);

  const sessionsByVisitor = new Map<string, StorefrontVisitorSession[]>();
  let totalTimeSpentSec = 0;
  let totalProductViews = 0;
  let totalInquiries = 0;

  const deviceBreakdown: DeviceBreakdownStat = {
    desktop: 0,
    mobile: 0,
    tablet: 0,
    total: filteredSessions.length,
  };

  const categoryMap = new Map<string, { sessionsCount: number; productViewsCount: number }>();
  const searchMap = new Map<string, { count: number; lastSearchedAt: string | null }>();

  // Map existing catalog items first so zero-view products are preserved accurately
  const productAggMap = new Map<string, ProductEngagementSummary>();
  const catalogIds = new Set<string>();

  for (const fabric of fabrics || []) {
    if (!fabric || !fabric.id) continue;
    catalogIds.add(fabric.id);
    const totalStock = Object.values(fabric.stockByLocation || {}).reduce<number>(
      (acc, val) => acc + (Number(val) || 0),
      0
    );
    productAggMap.set(fabric.id, {
      fabricId: fabric.id,
      fabricCode: fabric.code || '',
      fabricName: fabric.name || 'Unnamed Fabric',
      category: fabric.category || 'Uncategorized',
      views: 0,
      durationSeconds: 0,
      avgViewDurationSec: 0,
      inquiries: 0,
      lastViewedAt: null,
      totalStock,
      retailPrice: Number(fabric.retailPrice) || 0,
      isInCatalog: true,
    });
  }

  for (const session of filteredSessions) {
    const vid = session.visitorId || session.id;
    const list = sessionsByVisitor.get(vid) || [];
    list.push(session);
    sessionsByVisitor.set(vid, list);

    const sessionDur = Math.max(0, Math.round(Number(session.durationSeconds) || 0));
    totalTimeSpentSec += sessionDur;
    totalInquiries += Math.max(0, Math.round(Number(session.totalInquiries) || 0));

    if (session.deviceType === 'mobile') deviceBreakdown.mobile += 1;
    else if (session.deviceType === 'tablet') deviceBreakdown.tablet += 1;
    else deviceBreakdown.desktop += 1;

    // Categories browsed in session filters
    const seenCatsInSession = new Set<string>();
    for (const cat of session.categoriesBrowsed || []) {
      const cleanCat = (cat || '').trim();
      if (!cleanCat || cleanCat === 'All' || seenCatsInSession.has(cleanCat)) continue;
      seenCatsInSession.add(cleanCat);
      const entry = categoryMap.get(cleanCat) || { sessionsCount: 0, productViewsCount: 0 };
      entry.sessionsCount += 1;
      categoryMap.set(cleanCat, entry);
    }

    // Search queries logged in session
    const seenQueriesInSession = new Set<string>();
    const sessionTimestamp = session.lastActiveAt || session.startedAt || null;
    for (const rawQ of session.searchQueries || []) {
      const cleanQ = (rawQ || '').trim().toLowerCase();
      if (cleanQ.length < 2 || seenQueriesInSession.has(cleanQ)) continue;
      seenQueriesInSession.add(cleanQ);
      const existingQ = searchMap.get(cleanQ) || { count: 0, lastSearchedAt: null };
      const nextLastSearchedAt =
        sessionTimestamp && (!existingQ.lastSearchedAt || sessionTimestamp > existingQ.lastSearchedAt)
          ? sessionTimestamp
          : existingQ.lastSearchedAt;
      searchMap.set(cleanQ, {
        count: existingQ.count + 1,
        lastSearchedAt: nextLastSearchedAt,
      });
    }

    // Per-product views
    const pvMap = session.productViews || {};
    let sessionViewsSum = 0;
    for (const stat of Object.values(pvMap)) {
      if (!stat || !stat.fabricId) continue;
      const vCount = Math.max(0, Math.round(Number(stat.views) || 0));
      const vDur = Math.max(0, Math.round(Number(stat.durationSeconds) || 0));
      const vInq = Math.max(0, Math.round(Number(stat.inquiries) || 0));
      sessionViewsSum += vCount;

      const existing = productAggMap.get(stat.fabricId) || {
        fabricId: stat.fabricId,
        fabricCode: stat.fabricCode || '',
        fabricName: stat.fabricName || 'Archived Fabric',
        category: stat.category || 'Uncategorized',
        views: 0,
        durationSeconds: 0,
        avgViewDurationSec: 0,
        inquiries: 0,
        lastViewedAt: null,
        totalStock: 0,
        retailPrice: 0,
        isInCatalog: catalogIds.has(stat.fabricId),
      };

      existing.views += vCount;
      existing.durationSeconds += vDur;
      existing.inquiries += vInq;
      if (
        stat.lastViewedAt &&
        (!existing.lastViewedAt || stat.lastViewedAt > existing.lastViewedAt)
      ) {
        existing.lastViewedAt = stat.lastViewedAt;
      }
      productAggMap.set(stat.fabricId, existing);

      // Attribute product views to category interest
      const catKey = (existing.category || stat.category || '').trim();
      if (catKey) {
        const catEntry = categoryMap.get(catKey) || { sessionsCount: 0, productViewsCount: 0 };
        catEntry.productViewsCount += vCount;
        categoryMap.set(catKey, catEntry);
      }
    }

    totalProductViews += Math.max(sessionViewsSum, Number(session.totalProductViews) || 0);
  }

  let returningVisitors = 0;
  for (const [, visSessions] of sessionsByVisitor.entries()) {
    if (visSessions.length > 1 || visSessions.some((s) => s.isReturningVisitor)) {
      returningVisitors += 1;
    }
  }

  const uniqueVisitors = sessionsByVisitor.size;
  const totalSessions = filteredSessions.length;
  const returningRatePercent =
    uniqueVisitors > 0 ? Math.round((returningVisitors / uniqueVisitors) * 100) : 0;
  const avgSessionDurationSec =
    totalSessions > 0 ? Math.round(totalTimeSpentSec / totalSessions) : 0;

  const allProducts = Array.from(productAggMap.values()).map((p) => ({
    ...p,
    avgViewDurationSec: p.views > 0 ? Math.round(p.durationSeconds / p.views) : 0,
  }));

  const productRankings = [...allProducts].sort((a, b) => {
    if (b.views !== a.views) return b.views - a.views;
    if (b.durationSeconds !== a.durationSeconds) return b.durationSeconds - a.durationSeconds;
    if (b.inquiries !== a.inquiries) return b.inquiries - a.inquiries;
    return a.fabricName.localeCompare(b.fabricName);
  });

  const viewedProducts = productRankings.filter((p) => p.views > 0);
  const mostViewedProduct = viewedProducts.length > 0 ? viewedProducts[0] : null;

  const longestViewedProduct =
    viewedProducts.length > 0
      ? [...viewedProducts].sort((a, b) => b.durationSeconds - a.durationSeconds)[0]
      : null;

  const catalogProductsAsc = allProducts
    .filter((p) => p.isInCatalog)
    .sort((a, b) => {
      if (a.views !== b.views) return a.views - b.views;
      if (a.durationSeconds !== b.durationSeconds) return a.durationSeconds - b.durationSeconds;
      return a.fabricName.localeCompare(b.fabricName);
    });

  const viewedCatalogProductsAsc = catalogProductsAsc.filter((p) => p.views > 0);
  const zeroViewProducts = catalogProductsAsc.filter((p) => p.views === 0);

  const leastViewedActiveProduct =
    viewedCatalogProductsAsc.length > 0 ? viewedCatalogProductsAsc[0] : null;
  const leastViewedCatalogProduct =
    catalogProductsAsc.length > 0 ? catalogProductsAsc[0] : null;

  const topCategories: CategoryInterestStat[] = Array.from(categoryMap.entries())
    .map(([category, counts]) => ({
      category,
      sessionsCount: counts.sessionsCount,
      productViewsCount: counts.productViewsCount,
    }))
    .sort((a, b) => {
      const scoreA = a.productViewsCount * 2 + a.sessionsCount;
      const scoreB = b.productViewsCount * 2 + b.sessionsCount;
      return scoreB - scoreA;
    });

  const customerSearchInsights: CustomerSearchInsight[] = Array.from(searchMap.entries())
    .map(([query, meta]) => {
      const matchingProductsCount = (fabrics || []).filter((f) => {
        if (!f) return false;
        return (
          (f.name && f.name.toLowerCase().includes(query)) ||
          (f.category && f.category.toLowerCase().includes(query)) ||
          (f.color && f.color.toLowerCase().includes(query)) ||
          (f.description && f.description.toLowerCase().includes(query)) ||
          (f.code && f.code.toLowerCase().includes(query))
        );
      }).length;

      return {
        query,
        count: meta.count,
        matchingProductsCount,
        hasCatalogMatch: matchingProductsCount > 0,
        lastSearchedAt: meta.lastSearchedAt,
      };
    })
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (a.matchingProductsCount !== b.matchingProductsCount) {
        return a.matchingProductsCount - b.matchingProductsCount;
      }
      return a.query.localeCompare(b.query);
    });

  const topSearches: SearchQueryStat[] = customerSearchInsights
    .slice(0, 10)
    .map(({ query, count }) => ({ query, count }));

  const totalSearchEvents = customerSearchInsights.reduce((sum, item) => sum + item.count, 0);
  const uniqueSearchTermsCount = customerSearchInsights.length;
  const unmatchedSearchTermsCount = customerSearchInsights.filter((item) => !item.hasCatalogMatch).length;

  // Daily traffic breakdown (last 7 days up to `now` for compact chart visibility)
  const dayBuckets = new Map<
    string,
    { label: string; sessions: number; visitorIds: Set<string>; productViews: number; durationSum: number }
  >();
  const chartDays = range === 'today' ? 1 : 7;
  for (let i = chartDays - 1; i >= 0; i--) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = getLocalDateKey(dt);
    const label = dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    dayBuckets.set(key, {
      label,
      sessions: 0,
      visitorIds: new Set(),
      productViews: 0,
      durationSum: 0,
    });
  }

  for (const s of filteredSessions) {
    const dt = new Date(s.startedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = getLocalDateKey(dt);
    const bucket = dayBuckets.get(key);
    if (!bucket) continue;
    bucket.sessions += 1;
    bucket.visitorIds.add(s.visitorId || s.id);
    bucket.productViews += Math.max(0, Number(s.totalProductViews) || 0);
    bucket.durationSum += Math.max(0, Number(s.durationSeconds) || 0);
  }

  const dailyTraffic: DailyTrafficPoint[] = Array.from(dayBuckets.entries()).map(([dateKey, b]) => ({
    dateKey,
    label: b.label,
    sessions: b.sessions,
    uniqueVisitors: b.visitorIds.size,
    productViews: b.productViews,
    avgDurationSec: b.sessions > 0 ? Math.round(b.durationSum / b.sessions) : 0,
  }));

  const recentSessions = [...filteredSessions].sort(
    (a, b) => new Date(b.lastActiveAt || b.startedAt).getTime() - new Date(a.lastActiveAt || a.startedAt).getTime()
  );

  return {
    range,
    totalSessions,
    uniqueVisitors,
    returningVisitors,
    returningRatePercent,
    totalTimeSpentSec,
    avgSessionDurationSec,
    totalProductViews,
    totalInquiries,
    staffPreviewSessionsExcluded,
    mostViewedProduct,
    longestViewedProduct,
    leastViewedActiveProduct,
    leastViewedCatalogProduct,
    zeroViewProductsCount: zeroViewProducts.length,
    productRankings,
    zeroViewProducts,
    topCategories,
    topSearches,
    customerSearchInsights,
    totalSearchEvents,
    uniqueSearchTermsCount,
    unmatchedSearchTermsCount,
    deviceBreakdown,
    dailyTraffic,
    recentSessions,
  };
}

export function buildWebsiteAnalyticsCsv(report: WebsiteAnalyticsReport): string {
  const escapeCsv = (val: string | number | null | undefined): string => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines: string[] = [
    'Report Section,Metric / Product,Code,Category,Views,Total Time (sec),Avg View (sec),Inquiries,Stock,In Catalog',
    `Summary,Unique Visitors,,,,${report.uniqueVisitors},,,,`,
    `Summary,Total Visits (Sessions),,,,${report.totalSessions},,,,`,
    `Summary,Returning Visitors,,,,${report.returningVisitors},,,,`,
    `Summary,Avg Session Duration (sec),,,,,${report.avgSessionDurationSec},,,`,
    `Summary,Total Product Views,,,,${report.totalProductViews},,,,`,
    `Summary,Total Inquiries,,,,${report.totalInquiries},,,,`,
  ];

  for (const p of report.productRankings) {
    lines.push(
      [
        'Product Engagement',
        escapeCsv(p.fabricName),
        escapeCsv(p.fabricCode),
        escapeCsv(p.category),
        p.views,
        p.durationSeconds,
        p.avgViewDurationSec,
        p.inquiries,
        p.totalStock,
        p.isInCatalog ? 'Yes' : 'Archived',
      ].join(',')
    );
  }

  for (const s of report.customerSearchInsights) {
    lines.push(
      [
        'Customer Web Search',
        escapeCsv(s.query),
        '',
        escapeCsv(s.hasCatalogMatch ? 'Matched' : 'No Catalog Match'),
        s.count,
        '',
        '',
        '',
        s.matchingProductsCount,
        s.hasCatalogMatch ? 'Yes' : 'No',
      ].join(',')
    );
  }

  return lines.join('\n');
}

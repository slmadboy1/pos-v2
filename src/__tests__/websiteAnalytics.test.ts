import { describe, it, expect } from 'vitest';
import {
  aggregateWebsiteAnalytics,
  buildWebsiteAnalyticsCsv,
  detectDeviceType,
  formatDuration,
} from '../utils/websiteAnalyticsUtils';
import { FabricItem, StorefrontVisitorSession } from '../types';

const makeFabric = (id: string, name: string, category: string, stock = 50): FabricItem => ({
  id,
  code: `SKU-${id}`,
  barcode: `890${id}`,
  name,
  category,
  weave: 'Plain',
  color: 'Ivory',
  colorHex: '#f8fafc',
  widthInches: 44,
  gsm: 180,
  rollId: `R-${id}`,
  batchNumber: `B-${id}`,
  unit: 'meters',
  stockByLocation: { loc_main: stock },
  costPrice: 500,
  retailPrice: 1200,
  wholesalePrice: 900,
  minWholesaleQty: 20,
  taxRatePercent: 5,
  hsnCode: '5007',
  featuredImage: '',
  description: 'Fine woven fabric',
});

const makeSession = (
  id: string,
  visitorId: string,
  startedAt: string,
  durationSeconds: number,
  overrides: Partial<StorefrontVisitorSession> = {}
): StorefrontVisitorSession => ({
  id,
  visitorId,
  isReturningVisitor: false,
  startedAt,
  lastActiveAt: startedAt,
  durationSeconds,
  deviceType: 'desktop',
  entryMode: 'landing_page',
  isStaffPreview: false,
  totalProductViews: 0,
  totalInquiries: 0,
  productViews: {},
  categoriesBrowsed: [],
  searchQueries: [],
  offersFilterUsed: false,
  ...overrides,
});

describe('Website Visitor & Product Activity Analytics', () => {
  const now = new Date('2026-11-14T10:00:00.000Z');
  const catalog = [
    makeFabric('f1', 'Royal Banarasi Silk', 'Silk', 120),
    makeFabric('f2', 'Pure Linen Mist', 'Linen', 85),
    makeFabric('f3', 'Unvisited Cotton Twill', 'Cotton', 40),
  ];

  it('formats durations cleanly across seconds, minutes, and hours', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(135)).toBe('2m 15s');
    expect(formatDuration(3660)).toBe('1h 1m');
  });

  it('detects device breakpoints accurately', () => {
    expect(detectDeviceType(390)).toBe('mobile');
    expect(detectDeviceType(768)).toBe('tablet');
    expect(detectDeviceType(1440)).toBe('desktop');
  });

  it('computes unique visitors, returning visitors, average duration, and most/least/zero-viewed products', () => {
    const sessions: StorefrontVisitorSession[] = [
      makeSession('s1', 'vis_a', '2026-11-14T08:00:00.000Z', 180, {
        deviceType: 'mobile',
        categoriesBrowsed: ['Silk'],
        searchQueries: ['Banarasi Silk'],
        totalProductViews: 3,
        totalInquiries: 1,
        productViews: {
          f1: {
            fabricId: 'f1',
            fabricCode: 'SKU-f1',
            fabricName: 'Royal Banarasi Silk',
            category: 'Silk',
            views: 2,
            durationSeconds: 70,
            inquiries: 1,
            lastViewedAt: '2026-11-14T08:02:00.000Z',
          },
          f2: {
            fabricId: 'f2',
            fabricCode: 'SKU-f2',
            fabricName: 'Pure Linen Mist',
            category: 'Linen',
            views: 1,
            durationSeconds: 20,
            inquiries: 0,
            lastViewedAt: '2026-11-14T08:03:00.000Z',
          },
        },
      }),
      // Returning visit by same visitor vis_a
      makeSession('s2', 'vis_a', '2026-11-13T14:00:00.000Z', 120, {
        isReturningVisitor: true,
        deviceType: 'desktop',
        categoriesBrowsed: ['Silk'],
        searchQueries: ['banarasi silk', 'linen'],
        totalProductViews: 2,
        productViews: {
          f1: {
            fabricId: 'f1',
            fabricCode: 'SKU-f1',
            fabricName: 'Royal Banarasi Silk',
            category: 'Silk',
            views: 2,
            durationSeconds: 50,
            inquiries: 0,
            lastViewedAt: '2026-11-13T14:02:00.000Z',
          },
        },
      }),
      // New visitor vis_b
      makeSession('s3', 'vis_b', '2026-11-12T09:00:00.000Z', 60, {
        deviceType: 'tablet',
      }),
    ];

    const report = aggregateWebsiteAnalytics({
      sessions,
      fabrics: catalog,
      range: '7d',
      includeStaffPreviews: false,
      now,
    });

    expect(report.totalSessions).toBe(3);
    expect(report.uniqueVisitors).toBe(2);
    expect(report.returningVisitors).toBe(1);
    expect(report.returningRatePercent).toBe(50);
    expect(report.totalTimeSpentSec).toBe(360);
    expect(report.avgSessionDurationSec).toBe(120);
    expect(report.totalProductViews).toBe(5);
    expect(report.totalInquiries).toBe(1);

    // Most viewed: Royal Banarasi Silk (4 views, 120s)
    expect(report.mostViewedProduct?.fabricId).toBe('f1');
    expect(report.mostViewedProduct?.views).toBe(4);
    expect(report.mostViewedProduct?.avgViewDurationSec).toBe(30);

    // Least viewed active: Pure Linen Mist (1 view)
    expect(report.leastViewedActiveProduct?.fabricId).toBe('f2');
    expect(report.leastViewedActiveProduct?.views).toBe(1);

    // Least viewed in catalog (unviewed): Unvisited Cotton Twill (0 views)
    expect(report.leastViewedCatalogProduct?.fabricId).toBe('f3');
    expect(report.zeroViewProductsCount).toBe(1);

    // Device split & searches
    expect(report.deviceBreakdown).toEqual({ desktop: 1, mobile: 1, tablet: 1, total: 3 });
    expect(report.topSearches[0]).toEqual({ query: 'banarasi silk', count: 2 });
    expect(report.topCategories[0].category).toBe('Silk');

    // Viewed vs zero-view separation
    expect(report.productRankings.filter((p) => p.views > 0).map((p) => p.fabricId)).toEqual(['f1', 'f2']);
    expect(report.zeroViewProducts.map((p) => p.fabricId)).toEqual(['f3']);

    // Detailed Customer Search Insights
    expect(report.totalSearchEvents).toBe(3);
    expect(report.uniqueSearchTermsCount).toBe(2);
    expect(report.unmatchedSearchTermsCount).toBe(0);
    expect(report.customerSearchInsights[0]).toEqual({
      query: 'banarasi silk',
      count: 2,
      matchingProductsCount: 1,
      hasCatalogMatch: true,
      lastSearchedAt: '2026-11-14T08:00:00.000Z',
    });

    // CSV output includes products & summary
    const csv = buildWebsiteAnalyticsCsv(report);
    expect(csv).toContain('Royal Banarasi Silk');
    expect(csv).toContain('Unvisited Cotton Twill');
    expect(csv).toContain('Customer Web Search,banarasi silk');
  });

  it('tracks unmatched customer searches so admins can spot missing inventory demand', () => {
    const sessions: StorefrontVisitorSession[] = [
      makeSession('s_search_1', 'vis_x', '2026-11-14T07:00:00.000Z', 45, {
        searchQueries: ['organza floral', 'Banarasi Silk'],
      }),
      makeSession('s_search_2', 'vis_y', '2026-11-14T09:15:00.000Z', 60, {
        searchQueries: ['organza floral', 'velvet bridal'],
      }),
    ];

    const report = aggregateWebsiteAnalytics({
      sessions,
      fabrics: catalog,
      range: 'today',
      includeStaffPreviews: false,
      now,
    });

    expect(report.totalSearchEvents).toBe(4);
    expect(report.uniqueSearchTermsCount).toBe(3);
    expect(report.unmatchedSearchTermsCount).toBe(2);

    const organza = report.customerSearchInsights.find((i) => i.query === 'organza floral');
    expect(organza).toEqual({
      query: 'organza floral',
      count: 2,
      matchingProductsCount: 0,
      hasCatalogMatch: false,
      lastSearchedAt: '2026-11-14T09:15:00.000Z',
    });

    const csv = buildWebsiteAnalyticsCsv(report);
    expect(csv).toContain('Customer Web Search,organza floral,,No Catalog Match,2');
  });

  it('filters by time range and excludes staff preview sessions unless toggled on', () => {
    const sessions: StorefrontVisitorSession[] = [
      makeSession('s_today_cust', 'vis_1', '2026-11-14T09:00:00.000Z', 90),
      makeSession('s_today_staff', 'vis_staff', '2026-11-14T09:30:00.000Z', 300, {
        isStaffPreview: true,
      }),
      makeSession('s_old', 'vis_2', '2026-10-01T12:00:00.000Z', 240),
    ];

    const todayOnly = aggregateWebsiteAnalytics({
      sessions,
      fabrics: catalog,
      range: 'today',
      includeStaffPreviews: false,
      now,
    });
    expect(todayOnly.totalSessions).toBe(1);
    expect(todayOnly.staffPreviewSessionsExcluded).toBe(1);
    expect(todayOnly.avgSessionDurationSec).toBe(90);

    const todayWithStaff = aggregateWebsiteAnalytics({
      sessions,
      fabrics: catalog,
      range: 'today',
      includeStaffPreviews: true,
      now,
    });
    expect(todayWithStaff.totalSessions).toBe(2);
    expect(todayWithStaff.staffPreviewSessionsExcluded).toBe(0);
    expect(todayWithStaff.avgSessionDurationSec).toBe(195);

    const allTime = aggregateWebsiteAnalytics({
      sessions,
      fabrics: catalog,
      range: 'all',
      includeStaffPreviews: false,
      now,
    });
    expect(allTime.totalSessions).toBe(2);
  });
});

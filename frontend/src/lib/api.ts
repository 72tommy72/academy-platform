/**
 * One typed client for the Academy API (NestJS, /api/v1).
 * Every screen talks to the real endpoints through this file: no mocks.
 */

/**
 * Where the API lives. Same-origin by default (`/api/v1`, proxied by the host);
 * set VITE_API_BASE at build time to point a static deploy at another host,
 * e.g. https://api.example.com/api/v1
 */
export const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? 'https://academy-platform-api.vercel.app/api/v1';

const ACCESS_KEY = 'academy.access';
const REFRESH_KEY = 'academy.refresh';

export const tokens = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  set(access: string | null, refresh?: string | null) {
    if (access) localStorage.setItem(ACCESS_KEY, access);
    else localStorage.removeItem(ACCESS_KEY);
    if (refresh !== undefined) {
      if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
      else localStorage.removeItem(REFRESH_KEY);
    }
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

function withQuery(path: string, query?: Query) {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

let refreshing: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  const refreshToken = tokens.refresh;
  if (!refreshToken) return false;
  if (!refreshing) {
    refreshing = fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
      .then(async (r) => {
        if (!r.ok) return false;
        const data = (await r.json()) as { accessToken: string; refreshToken?: string };
        tokens.set(data.accessToken, data.refreshToken ?? refreshToken);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

async function raw<T>(method: string, path: string, body?: unknown, isForm = false): Promise<T> {
  const headers: Record<string, string> = {};
  const access = tokens.access;
  if (access) headers.Authorization = `Bearer ${access}`;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  // The API localises its messages (checklists, validation) by this header.
  try {
    const locale = localStorage.getItem('academy.locale');
    if (locale) headers['Accept-Language'] = locale === 'en' ? 'en' : 'ar';
  } catch {
    /* storage blocked */
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    credentials: 'include',
  });

  if (res.status === 401 && tokens.refresh && !path.startsWith('/auth/')) {
    if (await refreshSession()) return raw<T>(method, path, body, isForm);
  }

  if (!res.ok) {
    let message = res.statusText;
    let code: string | undefined;
    try {
      const data = await res.json();
      message = Array.isArray(data.message) ? data.message.join('. ') : data.message || message;
      code = data.code;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message, code);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => raw<T>('GET', withQuery(path, query)),
  post: <T>(path: string, body?: unknown) => raw<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => raw<T>('PATCH', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => raw<T>('PUT', path, body ?? {}),
  del: <T>(path: string) => raw<T>('DELETE', path),
  form: <T>(path: string, body: FormData) => raw<T>('POST', path, body, true),
  formPatch: <T>(path: string, body: FormData) => raw<T>('PATCH', path, body, true),
};

/** Authenticated file download (receipts, certificates): fetch as blob, then save. */
export async function downloadFile(path: string, filename: string) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: tokens.access ? { Authorization: `Bearer ${tokens.access}` } : {},
    credentials: 'include',
  });
  if (!res.ok) throw new ApiError(res.status, 'Download failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------------------
// Types — the shapes the API actually returns
// ---------------------------------------------------------------------------

export type Role = 'student' | 'instructor' | 'admin';
export type Locale = 'ar' | 'en';

export interface User {
  id: string;
  email: string;
  userName: string;
  role: Role;
  isConfirmed: boolean;
  phone: string | null;
  bio: string | null;
  avatar: string | null;
  locale: Locale;
  lastLogin: string | null;
  twoFactorEnabledAt: string | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface TwoFactorChallenge {
  twoFactorRequired: true;
  /** Short-lived token the second step exchanges for a session */
  challengeToken: string;
}

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  user: Pick<User, 'id' | 'email' | 'userName' | 'role'>;
}

export interface Paginated<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export type CourseLevel = 'beginner' | 'intermediate' | 'advanced';
export type CourseStatus = 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';

export interface Teacher {
  id: string;
  userName: string;
  bio: string | null;
  avatar: string | null;
}

export interface Course {
  id: string;
  title: string;
  /** English title: printed on the English certificate */
  titleEn?: string | null;
  slug: string;
  subtitle: string | null;
  description: string | null;
  thumbnail: string | null;
  level: CourseLevel;
  language: string;
  price: number;
  compareAtPrice: number | null;
  currency: string;
  includedInSubscription: boolean;
  requirements: string[];
  outcomes: string[];
  status: CourseStatus;
  reviewNote: string | null;
  submittedAt: string | null;
  publishedAt: string | null;
  ratingAverage: number;
  ratingCount: number;
  studentsCount: number;
  lessonsCount: number;
  totalDurationSeconds: number;
  promoLessonId: string | null;
  categoryId: string;
  category: { id: string; name: string };
  teacherId: string;
  teacher: Teacher;
  createdAt: string;
  updatedAt: string;
}

export type LessonType = 'video' | 'article' | 'quiz' | 'assignment';

export interface CurriculumLesson {
  id: string;
  title: string;
  type: LessonType;
  durationSeconds: number | null;
  isFreePreview: boolean;
  order: number;
  locked: boolean;
}

export interface Section {
  id: string;
  title: string;
  order: number;
  lessons: CurriculumLesson[];
}

export interface CourseDetail extends Course {
  curriculum: Section[];
  promo: { id: string; title: string; videoUrl: string | null; thumbnail: string | null } | null;
  viewer: {
    canManage: boolean;
    enrolled: boolean;
    progressPercent: number;
    inWishlist: boolean;
    viaSubscription: boolean;
    subscriptionExpired: boolean;
  };
}

export interface ReviewPage extends Paginated<Review> {
  summary: {
    average: number | null;
    count: number;
    distribution: { rating: number; count: number }[];
  };
  /** The signed-in viewer's own review of this course, when they have one */
  mine: Review | null;
}

export interface Review {
  id: string;
  rating: number;
  comment: string | null;
  studentId: string;
  courseId: string;
  student: { id: string; userName: string; avatar: string | null };
  instructorReply: string | null;
  instructorReplyAt: string | null;
  createdAt: string;
}

export interface HomeResponse {
  banners: { id: string; title: string; subtitle: string | null; imageUrl: string; linkType: string; linkTarget: string | null }[];
  featured: Course[];
  popular: Course[];
  newest: Course[];
  topRated: Course[];
  categories: { id: string; name: string; coursesCount: number }[];
}

export interface Category {
  id: string;
  name: string;
  /** Arabic label entered by an admin; null means "use name". */
  nameAr?: string | null;
  description: string | null;
  coursesCount: number;
}

export interface Enrollment {
  id: string;
  studentId: string;
  courseId: string;
  course: Pick<Course, 'id' | 'title' | 'slug' | 'thumbnail' | 'status' | 'lessonsCount' | 'teacherId'> & {
    category?: { id: string; name: string } | null;
  };
  progressPercent: number;
  completedLessonsCount: number;
  completed: boolean;
  completedAt: string | null;
  lastLessonId: string | null;
  lastLesson: { id: string; title: string; type: LessonType } | null;
  lastAccessedAt: string | null;
  viaSubscription: boolean;
  enrolledAt: string;
  certificate: { id: string; code: string } | null;
  accessPaused: boolean;
}

export interface QuoteItem {
  kind: 'course' | 'bundle';
  courseId: string | null;
  courseTitle: string;
  teacherId: string;
  bundleId: string | null;
  price: number;
  discount: number;
  finalPrice: number;
  /** Admin only: the affiliate's share of this line (never shown to the buyer) */
  affiliateId?: string | null;
  affiliateCommission?: number;
}

export interface Quote {
  currency: string;
  items: QuoteItem[];
  subtotal: number;
  discount: number;
  total: number;
  coupon: { code: string; discount: number } | null;
  bundles: { id: string; title: string; price: number }[];
}

export interface CartItem {
  id: string;
  kind: 'course' | 'bundle';
  course: Pick<Course, 'id' | 'title' | 'slug' | 'thumbnail' | 'price' | 'compareAtPrice' | 'currency' | 'ratingAverage' | 'ratingCount' | 'teacherId'> | null;
  bundle: { id: string; title: string; price: number } | null;
  available: boolean;
  problem: string | null;
}

export interface Cart {
  items: CartItem[];
  count: number;
  checkout: { courseIds: string[]; bundleIds: string[] };
  quote: Quote | null;
  quoteError: string | null;
}

export type OrderStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';

export interface OrderItem {
  id: string;
  kind: 'course' | 'bundle' | 'subscription';
  courseId: string | null;
  courseTitle: string;
  teacherId: string | null;
  price: number;
  discount: number;
  finalPrice: number;
  /** Admin only: the affiliate's share of this line (never shown to the buyer) */
  affiliateId?: string | null;
  affiliateCommission?: number;
}

export interface Order {
  id: string;
  /** The order's readable number: ORD-1001. */
  orderNumber: string | null;
  /** The readable number on the receipt: RC-1001. Null until the order is paid. */
  receiptNumber: string | null;
  userId: string;
  status: OrderStatus;
  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  couponCode: string | null;
  provider: string;
  providerTransactionId: string | null;
  checkoutUrl: string | null;
  failureReason: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  refundReason: string | null;
  isGift: boolean;
  attentionReason: string | null;
  attentionAt: string | null;
  providerRefundId?: string | null;
  accessRevokedAt?: string | null;
  refund?: OrderRefund | null;
  gift?: { id: string; status: string } | null;
  items: OrderItem[];
  createdAt: string;
  user?: { id: string; userName: string; email: string };
}

export type RefundRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export type RefundBlock =
  | 'unavailable'
  | 'not_paid'
  | 'free'
  | 'refund_in_progress'
  | 'already_requested'
  | 'declined'
  | 'course_completed'
  | 'gift_redeemed'
  | 'window_over';

export interface RefundRequestRow {
  id: string;
  orderId: string;
  order?: { id: string; status: OrderStatus; currency: string; total: number; paidAt: string | null };
  userId: string;
  reason: string;
  details: string | null;
  status: RefundRequestStatus;
  adminNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderRefund {
  canRequest: boolean;
  blockedBy: RefundBlock | null;
  deadline: string | null;
  request: RefundRequestRow | null;
}

export interface AppConfig {
  appName: string;
  locales: string[];
  support: { email: string | null; whatsapp: string | null; phone: string | null; url: string | null };
  legal: { termsUrl: string | null; privacyUrl: string | null; refundPolicyUrl: string | null };
  refunds: { requestDays: number };
  mobile: {
    minVersion: { ios: string | null; android: string | null };
    storeUrl: { ios: string | null; android: string | null };
  };
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actor: { id: string; userName: string; email: string } | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  requestId: string | null;
  createdAt: string;
}

import type { HomeBanner, FeaturedEntry } from '../pages/admin/Home';
export type { HomeBanner, FeaturedEntry };

export interface RefundProgressEntry {
  courseId: string;
  courseTitle: string;
  progressPercent: number;
  certificateIssued: boolean;
}

export interface AdminRefundRequest {
  id: string;
  orderId: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reason: string;
  details: string | null;
  adminNote: string | null;
  decidedAt: string | null;
  decidedBy: { id: string; userName: string } | null;
  progress: RefundProgressEntry[];
  createdAt: string;
  order?: Order;
  user?: { id: string; userName: string; email: string; avatar?: string | null };
}

export interface AdminPayout {
  id: string;
  status: 'requested' | 'processing' | 'paid' | 'rejected' | 'cancelled';
  amount: number;
  currency: string;
  method: string | null;
  requestedAt: string;
  user?: { id: string; userName: string; email: string };
}

export interface AdminReport {
  id: string;
  targetType: 'course' | 'review' | 'question' | 'answer' | 'user';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
  reporter?: { id: string; userName: string } | null;
  target?: { exists: boolean; ownerId: string | null; summary: string | null } | null;
}

export interface FeatureFlag {
  key: string;
  description: string;
  enabled: boolean;
  rolloutPercent: number;
  roles: string[];
  userIds: string[];
  note: string | null;
  overridden: boolean;
  updatedAt: string | null;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  description: string | null;
  interval: 'month' | 'year';
  price: number;
  currency: string;
  isActive: boolean;
  createdAt: string;
}

export interface SubscriptionPeriod {
  id: string;
  planId: string;
  planName: string;
  startsAt: string;
  endsAt: string;
  amount: number;
  currency: string;
  orderId: string | null;
  refunded: boolean;
}

export interface SubscriptionStatus {
  active: boolean;
  activeUntil: string | null;
  currentPlan: { id: string; name: string } | null;
  periods: SubscriptionPeriod[];
}

export const subscriptions = {
  plans: () => api.get<SubscriptionPlan[]>('/subscriptions/plans'),
  mine: () => api.get<SubscriptionStatus>('/subscriptions/me'),
  checkout: (body: { planId: string; provider?: string; phone?: string }) =>
    api.post<{ order: { id: string }; checkoutUrl?: string }>('/subscriptions/checkout', body),
};

export interface AdminAffiliate {
  userId: string;
  userName: string;
  email: string;
  avatar: string | null;
  code: string;
  isActive: boolean;
  commissionPercent: number | null;
  note: string | null;
  clicks: number;
  sales: number;
  commissions: { currency: string; earned: number; reversed: number; net: number }[];
  createdAt: string;
}

export interface AdminCategory {
  id: string;
  name: string;
  nameAr?: string | null;
  description: string | null;
  coursesCount?: number;
  totalCoursesCount?: number;
  createdAt: string;
}

export interface Notification {
  id: string;
  title: string;
  message: string;
  data: { type?: string; courseId?: string; orderId?: string } | null;
  isRead: boolean;
  createdAt: string;
}

export interface InstructorDashboard {
  courses: { total: number; byStatus: Record<string, number> };
  students: number;
  rating: { average: number; count: number };
  revenue: { currency: string; total: number; last30Days: number }[];
  perCourse: {
    id: string;
    title: string;
    slug: string;
    status: CourseStatus;
    price: number;
    currency: string;
    studentsCount: number;
    ratingAverage: number;
    ratingCount: number;
    revenue: number;
    sales: number;
  }[];
  monthly: { month: string; enrollments: number; revenue: number }[];
  recentEnrollments: {
    id: string;
    enrolledAt: string;
    progressPercent: number;
    courseId: string;
    courseTitle: string;
    studentId: string;
    studentName: string;
    studentAvatar: string | null;
  }[];
  earnings: { pending: number; available: number; currency: string }[];
}

export interface AdminDashboard {
  users: { total: number; byRole: Record<string, number>; newLast30Days: number };
  courses: { total: number; byStatus: Record<string, number>; pendingReview: number };
  enrollments: { total: number; last30Days: number; completed: number };
  orders: { byStatus: Record<string, number> };
  revenue: { currency: string; total: number; last30Days: number; platformFees: number; affiliateCommissions: number; subscriptionsSold: number; sharesPaid: number }[];
  topCourses: { id: string; title: string; slug: string; studentsCount: number; ratingAverage: number; ratingCount: number }[];
  payoutsToProcess: number;
  openReports: { reports: number; items: number };
  refundRequestsPending: number;
  ordersNeedingAttention: number;
  monthly: { month: string; signups: number; enrollments: number; revenue: number }[];
}

export interface LessonResource {
  id: string;
  fileName?: string;
  name?: string;
  url: string;
  mimeType?: string;
  byteSize?: number;
  size?: number;
}

export interface Lesson {
  id: string;
  title: string;
  type: LessonType;
  content: string | null;
  videoUrl: string | null;
  hlsUrl: string | null;
  hlsStatus: string | null;
  durationSeconds: number | null;
  isFreePreview: boolean;
  order: number;
  sectionId: string;
  courseId: string;
  passingScore: number | null;
  quiz: {
    questions: { id: string; prompt: string; options: { id: string; text: string }[]; multiple: boolean }[];
    bestScore: number | null;
    attempts: number;
    passingScore?: number;
    passed?: boolean;
  } | null;
  assignment: { instructions: string | null; status: string | null; versions?: number } | null;
  resources: LessonResource[];
  navigation: { previousLessonId: string | null; nextLessonId: string | null };
  progress: { completed: boolean; completedAt: string | null; lastPositionSeconds: number } | null;
}

export interface LessonNote {
  id: string;
  body: string;
  positionSeconds: number | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
}

export interface CourseProgress {
  courseId: string;
  progressPercent: number;
  completedLessonsCount: number;
  lessonsCount: number;
  completed: boolean;
  lastLessonId: string | null;
  lessons: { lessonId: string; completed: boolean }[];
  quizzes: { lessonId: string; passed: boolean; bestScore: number | null }[];
  assignments: { lessonId: string; status: string }[];
}

export interface CourseAnalytics {
  courseId: string;
  generatedAt: string;
  enrolled: number;
  activeLast7Days: number;
  completionRate: number;
  averageProgress: number;
  averageDaysToComplete: number | null;
  funnel: { stage: string; count: number; rate: number }[];
  lessons: { lessonId: string; title: string; completionRate: number; stoppedHere: number }[];
  monthly: { month: string; enrollments: number; completions: number; sales: number; revenue: number; earnings: number }[];
}

export interface NotificationSettings {
  push: { courses: boolean; purchases: boolean; earnings: boolean; admin: boolean };
  email: { courses: boolean; purchases: boolean };
}

export interface SessionRow {
  id: string;
  deviceName: string | null;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface PublicInstructor {
  id: string;
  userName: string;
  bio: string | null;
  avatar: string | null;
  createdAt: string;
  stats: { courses: number; students: number; reviews: number; rating: number };
  courses: { id: string; title: string; subtitle: string | null; thumbnail: string | null; studentsCount: number; ratingAverage: number; price: number; currency: string }[];
}

export interface GiftCourseCard {
  id: string;
  title: string;
  lessonsCount?: number;
  thumbnail?: string | null;
}

export interface GiftPreview {
  status: 'pending_payment' | 'sent' | 'redeemed' | 'revoked';
  from: { userName: string; avatar: string | null } | null;
  recipientName: string | null;
  message: string | null;
  courses: GiftCourseCard[];
}

export interface SentGift {
  id: string;
  orderId: string;
  recipientEmail: string;
  recipientName: string | null;
  message: string | null;
  status: GiftPreview['status'];
  sentAt: string | null;
  redeemedAt: string | null;
  redeemedBy: { id: string; userName: string } | null;
  revokedAt: string | null;
  createdAt: string;
  courses: { id: string; title: string }[];
  order: { id: string; status: string; total: number; currency: string; paidAt: string | null };
}

export const gifts = {
  preview: (code: string) => api.post<GiftPreview>('/gifts/preview', { code }),
  redeem: (code: string) => api.post<{ courses: GiftCourseCard[] }>('/gifts/redeem', { code }),
  sent: (q?: Query) => api.get<Paginated<SentGift>>('/gifts/sent', q),
  resend: (id: string, body: { recipientEmail?: string; recipientName?: string }) =>
    api.post<SentGift>(`/gifts/${id}/resend`, body),
};

export const account = {
  me: () => api.get<User>('/users/me'),
  update: (body: { userName?: string; phone?: string | null; bio?: string | null; locale?: Locale }) =>
    api.patch<User>('/users/me', body),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.form<User>('/users/me/avatar', form);
  },
  removeAvatar: () => api.del<User>('/users/me/avatar'),
  changePassword: (body: { currentPassword?: string; newPassword: string; confirmPassword: string }) =>
    api.patch<void>('/auth/change-password', body),
  recoveryCodes: () => api.post<{ codes: string[] }>('/auth/2fa/recovery-codes'),
  twoFactorSetup: (password: string) =>
    api.post<{ secret: string; otpauthUrl: string; qrCode?: string }>('/auth/2fa/setup', { password }),
  twoFactorEnable: (body: { code: string; password?: string }) =>
    api.post<{ recoveryCodes: string[]; accessToken?: string; refreshToken?: string }>('/auth/2fa/enable', body),
  twoFactorDisable: (body: { password: string; code?: string; recoveryCode?: string }) =>
    api.post<void>('/auth/2fa/disable', body),
  sessions: () => api.get<SessionRow[]>('/auth/sessions'),
  endSession: (id: string) => api.del<void>(`/auth/sessions/${id}`),
  logoutAll: () => api.post<void>('/auth/logout-all'),
  settings: () => api.get<NotificationSettings>('/notifications/settings'),
  saveSettings: (body: NotificationSettings) => api.patch<NotificationSettings>('/notifications/settings', body),
  instructor: (id: string) => api.get<PublicInstructor>(`/instructors/${id}`),
};

export interface Certificate {
  id: string;
  code: string;
  courseId: string | null;
  courseTitle: string;
  studentName: string;
  instructorName: string | null;
  issuedAt: string;
  verifyUrl: string;
  pdfUrl: string;
}

export const certificates = {
  mine: (q?: Query) => api.get<Paginated<Certificate>>('/certificates/me', q),
  verify: (code: string) =>
    api.get<{ valid: boolean } & Certificate>(`/certificates/verify/${encodeURIComponent(code)}`),
};

export interface AffiliateProgram {
  commissionPercent: number;
  attributionDays: number;
  holdDays: number;
  payoutMinimum: number;
}

export interface AffiliateStats {
  clicks: number;
  clicksLast30Days: number;
  orders: number;
  coursesSold: number;
  conversionRate: number;
  commissions: { currency: string; earned: number; reversed: number; net: number }[];
}

export interface Affiliate {
  code: string;
  isActive: boolean;
  commissionPercent: number;
  attributionDays: number;
  link: string;
  courseLinkTemplate: string;
  joinedAt: string;
  stats: AffiliateStats;
}

export interface Referral {
  id: string;
  courseId: string | null;
  courseTitle: string;
  salePrice: number;
  commission: number;
  currency: string;
  status: string;
  paidAt: string | null;
}

export const affiliate = {
  program: () => api.get<AffiliateProgram>('/affiliates/program'),
  me: () => api.get<Affiliate>('/affiliates/me'),
  join: (code?: string) => api.post<Affiliate>('/affiliates/me', code ? { code } : {}),
  referrals: (q?: Query) => api.get<Paginated<Referral>>('/affiliates/me/referrals', q),
};

export const auth = {
  login: (email: string, password: string) => api.post<AuthResult | TwoFactorChallenge>('/auth/login', { email, password }),
  twoFactorVerify: (body: { challengeToken: string; code?: string; recoveryCode?: string }) =>
    api.post<AuthResult>('/auth/2fa/verify', body),
  resetPassword: (body: { email: string; code: string; newPassword: string; confirmPassword: string }) =>
    api.patch<void>('/auth/reset-password', body),
  register: (body: { email: string; userName: string; password: string; role: Role; locale: Locale }) =>
    api.post<{ id: string; email: string }>('/auth/register', body),
  me: () => api.get<User>('/users/me'),
  logout: () => api.post<void>('/auth/logout'),
  forgot: (email: string) => api.post<void>('/auth/forgot-password', { email }),
  emailChange: () => api.get<{ pendingEmail: string | null; expiresAt: string | null }>('/auth/change-email'),
  requestEmailChange: (body: { newEmail: string; password: string; code?: string; recoveryCode?: string }) =>
    api.post<{ pendingEmail: string; expiresAt: string }>('/auth/change-email', body),
  confirmEmailChange: (code: string) => api.post<AuthResult>('/auth/change-email/confirm', { code }),
  cancelEmailChange: () => api.del<void>('/auth/change-email'),
};

export const catalog = {
  home: () => api.get<HomeResponse>('/home'),
  categories: () => api.get<Category[]>('/categories'),
  search: (q: Query) => api.get<Paginated<Course>>('/courses', q),
  mine: (q: Query) => api.get<Paginated<Course>>('/courses/mine', q),
  course: (idOrSlug: string) => api.get<CourseDetail>(`/courses/${encodeURIComponent(idOrSlug)}`),
  related: (id: string, limit = 6) => api.get<Course[]>(`/courses/${id}/related`, { limit }),
  reviews: (courseId: string, q?: Query) => api.get<ReviewPage>(`/reviews/course/${courseId}`, q),
  liveSessions: (courseId: string) => api.get<LiveSession[]>(`/courses/${courseId}/live-sessions`),
  myLiveSessions: () => api.get<Paginated<LiveSession>>('/live-sessions/mine'),
};

export const reviews = {
  create: (body: { courseId: string; rating: number; comment?: string }) => api.post<Review>('/reviews', body),
  update: (id: string, body: { rating?: number; comment?: string }) => api.patch<Review>(`/reviews/${id}`, body),
  remove: (id: string) => api.del<void>(`/reviews/${id}`),
};

export const lessons = {
  get: (id: string) => api.get<Lesson>(`/lessons/${id}`),
  complete: (id: string) => api.post<void>(`/lessons/${id}/complete`),
  uncomplete: (id: string) => api.del<void>(`/lessons/${id}/complete`),
  savePosition: (id: string, positionSeconds: number) => api.put<void>(`/lessons/${id}/progress`, { positionSeconds }),
  notes: (id: string) => api.get<LessonNote[]>(`/lessons/${id}/notes`),
  addNote: (id: string, body: string, positionSeconds?: number) =>
    api.post<LessonNote>(`/lessons/${id}/notes`, { body, positionSeconds }),
  updateNote: (id: string, body: { body?: string; positionSeconds?: number | null }) =>
    api.patch<LessonNote>(`/notes/${id}`, body),
  deleteNote: (id: string) => api.del<void>(`/notes/${id}`),
  courseNotes: (courseId: string) =>
    api.get<Paginated<LessonNote & { lesson?: { id: string; title: string } }>>(`/courses/${courseId}/notes`),
  announcements: (courseId: string) => api.get<Paginated<Announcement>>(`/courses/${courseId}/announcements`),
  sendAnnouncement: (courseId: string, body: { title: string; body: string }) =>
    api.post<Announcement>(`/courses/${courseId}/announcements`, body),
  updateAnnouncement: (id: string, body: { title?: string; body?: string }) =>
    api.patch<Announcement>(`/announcements/${id}`, body),
  deleteAnnouncement: (id: string) => api.del<void>(`/announcements/${id}`),
  progress: (courseId: string) => api.get<CourseProgress>(`/courses/${courseId}/progress`),
  curriculum: (courseId: string) => api.get<Section[]>(`/courses/${courseId}/curriculum`),
  questions: (courseId: string, lessonId?: string) =>
    api.get<Paginated<{ id: string; body: string; answersCount: number; createdAt: string; user?: { userName: string } }>>(
      `/courses/${courseId}/questions`,
      { lessonId, limit: 10 },
    ),
};

export type LiveProvider = 'zoom' | 'jitsi' | 'link';

export interface LiveSession {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  provider: LiveProvider;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  cancelledAt: string | null;
  joinOpensAt: string;
  canJoin: boolean;
  recordingUrl: string | null;
  course?: { id: string; title: string; slug: string; thumbnail: string | null };
}

export const liveSessions = {
  mine: (q?: Query) => api.get<Paginated<LiveSession>>('/live-sessions/mine', q),
  forCourse: (courseId: string, q?: Query) => api.get<Paginated<LiveSession>>(`/courses/${courseId}/live-sessions`, q),
  get: (id: string) => api.get<LiveSession>(`/live-sessions/${id}`),
  join: (id: string) => api.post<string | { joinUrl?: string }>(`/live-sessions/${id}/join`),
  create: (courseId: string, body: LiveSessionDraft) => api.post<LiveSession>(`/courses/${courseId}/live-sessions`, body),
  update: (id: string, body: Partial<LiveSessionDraft> & { recordingUrl?: string }) =>
    api.patch<LiveSession>(`/live-sessions/${id}`, body),
  cancel: (id: string) => api.post<LiveSession>(`/live-sessions/${id}/cancel`),
  providers: () => api.get<{ available: LiveProvider[]; default: LiveProvider }>('/live-sessions/providers'),
  attendance: (id: string, q?: Query) =>
    api.get<
      Paginated<{
        user: { id: string; userName: string; email: string; avatar?: string | null };
        firstJoinedAt: string;
        lastJoinedAt: string;
        joins: number;
      }> & { summary: { joined: number; enrolled: number; attended: number; rate: number } }
    >(`/live-sessions/${id}/attendance`, q),
};

export interface LiveSessionDraft {
  title: string;
  description?: string;
  startsAt: string;
  durationMinutes: number;
  provider?: LiveProvider;
  joinUrl?: string;
}

export interface Answer {
  id: string;
  questionId: string;
  authorId: string;
  author: { id: string; userName: string; avatar: string | null } | null;
  body: string;
  isInstructor: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Question {
  id: string;
  courseId: string;
  lessonId: string | null;
  lesson?: { id: string; title: string } | null;
  authorId: string;
  author: { id: string; userName: string; avatar: string | null } | null;
  title: string;
  body: string;
  answersCount: number;
  isResolved: boolean;
  acceptedAnswerId: string | null;
  answers?: Answer[];
  createdAt: string;
  updatedAt: string;
}

export const discussions = {
  questions: (courseId: string, q?: Query) => api.get<Paginated<Question>>(`/courses/${courseId}/questions`, q),
  question: (id: string) => api.get<Question>(`/questions/${id}`),
  ask: (courseId: string, body: { title: string; body: string; lessonId?: string }) =>
    api.post<Question>(`/courses/${courseId}/questions`, body),
  answer: (id: string, body: { body: string }) => api.post<Answer>(`/questions/${id}/answers`, body),
  accept: (answerId: string) => api.post<Question>(`/answers/${answerId}/accept`),
  remove: (id: string) => api.del<void>(`/questions/${id}`),
  removeAnswer: (answerId: string) => api.del<void>(`/answers/${answerId}`),
};

export interface QuizAttemptResult {
  attemptId: string;
  score: number;
  passed: boolean;
  passingScore: number;
  correctCount: number;
  questionsCount: number;
  results: { questionId: string; correct: boolean; correctOptionIds?: string[]; explanation?: string | null }[];
}

export interface QuizAttemptRow {
  id: string;
  score: number;
  passed: boolean;
  correctCount: number;
  questionsCount: number;
  createdAt: string;
}

export const quizzes = {
  submit: (lessonId: string, answers: { questionId: string; optionIds: string[] }[]) =>
    api.post<QuizAttemptResult>(`/lessons/${lessonId}/quiz/attempts`, { answers }),
  attempts: (lessonId: string) => api.get<QuizAttemptRow[]>(`/lessons/${lessonId}/quiz/attempts`),
};

export type SubmissionStatus = 'submitted' | 'passed' | 'needs_revision';

export interface Submission {
  id: string;
  lessonId: string;
  courseId: string;
  attempt: number;
  status: SubmissionStatus;
  text: string | null;
  link: string | null;
  file: { id: string; name: string; mimeType: string; size: number | null; url: string } | null;
  score: number | null;
  feedback: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lesson?: { id: string; title: string };
  course?: { id: string; title: string };
  student?: { id: string; userName: string; avatar?: string | null } | null;
}

export interface MySubmissions {
  lessonId: string;
  status: SubmissionStatus | 'not_submitted';
  canSubmit: boolean;
  submissions: Submission[];
}

export const submissions = {
  mine: (lessonId: string) => api.get<MySubmissions>(`/lessons/${lessonId}/submissions/mine`),
  handIn: (lessonId: string, form: FormData) => api.form<Submission>(`/lessons/${lessonId}/submissions`, form),
  withdraw: (id: string) => api.del<void>(`/assignments/submissions/${id}`),
  list: (q?: Query) => api.get<Paginated<Submission>>('/assignments/submissions', q),
  get: (id: string) => api.get<Submission & { otherVersions: Submission[] }>(`/assignments/submissions/${id}`),
  review: (id: string, body: { status: 'passed' | 'needs_revision'; score?: number; feedback?: string }) =>
    api.post<Submission>(`/assignments/submissions/${id}/review`, body),
};

export const learning = {
  myEnrollments: (q?: Query) => api.get<Paginated<Enrollment>>('/enrollments/me', q),
  enroll: (courseId: string) => api.post<Enrollment>('/enrollments', { courseId }),
};

export interface CourseDraft {
  title: string;
  /** English title: printed on the English certificate */
  titleEn?: string;
  subtitle?: string;
  description?: string;
  thumbnail?: string | null;
  categoryId: string;
  level?: CourseLevel;
  language?: string;
  price?: number;
  compareAtPrice?: number | null;
  requirements?: string[];
  outcomes?: string[];
  includedInSubscription?: boolean;
  promoLessonId?: string | null;
}

export interface ChecklistItem {
  key: string;
  ok: boolean;
  message: string;
}

export const teaching = {
  submissionsWaiting: () => api.get<Paginated<unknown>>('/assignments/submissions', { status: 'submitted', limit: 1 }),
  myLiveSessions: () => api.get<Paginated<LiveSession>>('/live-sessions/mine'),
  course: (id: string) => api.get<CourseDetail>(`/courses/${id}`),
  createCourse: (body: CourseDraft) => api.post<Course>('/courses', body),
  updateCourse: (id: string, body: Partial<CourseDraft>) => api.patch<Course>(`/courses/${id}`, body),
  deleteCourse: (id: string) => api.del<void>(`/courses/${id}`),
  replyToReview: (id: string, body: string) => api.put<Review>(`/reviews/${id}/reply`, { body }),
  deleteReviewReply: (id: string) => api.del<Review>(`/reviews/${id}/reply`),
  submitCourse: (id: string) => api.post<Course>(`/courses/${id}/submit`),
  archiveCourse: (id: string) => api.post<Course>(`/courses/${id}/archive`),
  checklist: (id: string) => api.get<{ ready: boolean; canSubmit: boolean; items: ChecklistItem[] }>(`/courses/${id}/publishing-checklist`),
  curriculum: (courseId: string) => api.get<Section[]>(`/courses/${courseId}/curriculum`),
  reorder: (courseId: string, sections: { id: string; lessonIds: string[] }[]) =>
    api.put<Section[]>(`/courses/${courseId}/curriculum/order`, { sections }),
  addSection: (courseId: string, title: string) => api.post<Section>(`/courses/${courseId}/sections`, { title }),
  renameSection: (id: string, title: string) => api.patch<Section>(`/sections/${id}`, { title }),
  removeSection: (id: string) => api.del<void>(`/sections/${id}`),
  addLesson: (sectionId: string, body: { title: string; type: LessonType; isFreePreview?: boolean }) =>
    api.post<Lesson>(`/sections/${sectionId}/lessons`, body),
  updateLesson: (id: string, body: { title?: string; isFreePreview?: boolean; content?: string; sectionId?: string }) =>
    api.patch<Lesson>(`/lessons/${id}`, body),
  removeLesson: (id: string) => api.del<void>(`/lessons/${id}`),
  lesson: (id: string) => api.get<Lesson>(`/lessons/${id}`),
  saveLesson: (id: string, form: FormData) => api.formPatch<Lesson>(`/lessons/${id}`, form),
  addResource: (lessonId: string, form: FormData) => api.form<LessonResource>(`/lessons/${lessonId}/resources`, form),
  removeResource: (lessonId: string, resourceId: string) =>
    api.del<void>(`/lessons/${lessonId}/resources/${resourceId}`),
};

export const commerce = {
  cart: () => api.get<Cart>('/cart'),
  addToCart: (body: { courseId?: string; bundleId?: string }) => api.post<Cart>('/cart/items', body),
  removeFromCart: (id: string) => api.del<void>(`/cart/items/${id}`),
  providers: () => api.get<{ providers: string[]; default: string }>('/payments/providers'),
  checkout: (body: { courseIds: string[]; bundleIds?: string[]; couponCode?: string; provider?: string; phone?: string }) =>
    api.post<{ order: Order; checkoutUrl: string }>('/orders/checkout', body),
  orders: (q?: Query) => api.get<Paginated<Order>>('/orders/me', q),
  order: (id: string) => api.get<Order>(`/orders/${id}`),
  cancelOrder: (id: string) => api.post<Order>(`/orders/${id}/cancel`),
  requestRefund: (orderId: string, body: { reason: string; details?: string }) =>
    api.post<RefundRequestRow>(`/orders/${orderId}/refund-request`, body),
  myRefundRequests: (q?: Query) => api.get<Paginated<RefundRequestRow>>('/refund-requests/me', q),
  cancelRefundRequest: (id: string) => api.post<RefundRequestRow>(`/refund-requests/${id}/cancel`),
};

export const support = {
  config: () => api.get<AppConfig>('/app/config'),
  exportMe: () => downloadFile('/users/me/export', 'academy-data.json'),
};

export interface WishlistEntry {
  id: string;
  courseId: string;
  course: Course;
  createdAt: string;
}

export const wishlist = {
  list: (q?: Query) => api.get<Paginated<WishlistEntry>>('/wishlist', q),
  add: (courseId: string) => api.post<void>('/wishlist', { courseId }),
  remove: (courseId: string) => api.del<void>(`/wishlist/${courseId}`),
};

export const notifications = {
  list: (q?: Query) => api.get<Paginated<Notification> & { unreadCount: number }>('/notifications/me', q),
  markAllRead: () => api.post<void>('/notifications/me/read-all'),
  markRead: (id: string) => api.post<void>(`/notifications/${id}/read`),
  remove: (id: string) => api.del<void>(`/notifications/${id}`),
};

export interface AnalyticsCourseRow {
  id: string;
  title: string;
  slug: string;
  status: string;
  currency: string;
  students: number;
  activeLast7Days: number;
  completed: number;
  completionRate: number;
  averageProgress: number;
  rating: { average: number; count: number };
  salesLast30Days: number;
  revenueLast30Days: number;
  pendingReviews: number;
  upcomingLiveSessions: number;
  unansweredQuestions: number;
}

export interface AnalyticsOverview {
  instructorId: string;
  generatedAt: string;
  totals: {
    courses: number;
    students: number;
    activeLast7Days: number;
    completionRate: number;
    pendingReviews: number;
    upcomingLiveSessions: number;
    unansweredQuestions: number;
    revenueLast30Days: { currency: string; amount: number }[];
  };
  courses: AnalyticsCourseRow[];
}

export interface AnalyticsCourse {
  course: { id: string; title: string; status: string; currency: string };
  generatedAt: string;
  students: {
    enrolled: number;
    viaSubscription: number;
    newLast30Days: number;
    activeLast7Days: number;
    activeLast30Days: number;
    completed: number;
    completionRate: number;
    averageProgress: number;
    averageDaysToComplete: number | null;
  };
  funnel: { stage: string; students: number; rate: number }[];
  lessons: {
    id: string;
    position: number;
    title: string;
    type: LessonType;
    sectionId: string;
    sectionTitle: string;
    started: number;
    completed: number;
    completionRate: number;
    stoppedHere: number;
  }[];
  quizzes: {
    lessonId: string;
    title: string;
    attempts: number;
    students: number;
    passed: number;
    passRate: number;
    averageScore: number | null;
    averageAttempts: number | null;
    questions: { id: string; prompt: string; answered: number; correctRate: number }[];
  }[];
  assignments: {
    lessonId: string;
    title: string;
    students: number;
    submissions: number;
    pendingReviews: number;
    passed: number;
    revisionsRequested: number;
    passRate: number;
    averageScore: number | null;
    averageReviewHours: number | null;
  }[];
  live: {
    held: number;
    upcoming: number;
    averageAttendance: number | null;
    averageAttendanceRate: number | null;
    sessions: { id: string; title: string; startsAt: string; durationMinutes: number; attended: number; attendanceRate: number }[];
  };
  monthly: { month: string; enrollments: number; completions: number; sales: number; revenue: number; earnings: number }[];
  reviews: { count: number; average: number | null; distribution: { rating: number; count: number }[] };
}

export type CouponType = 'percentage' | 'fixed';

export interface BundleCourse {
  id: string;
  title: string;
  slug: string;
  thumbnail: string | null;
  price: number;
  status?: string;
}

export interface Bundle {
  id: string;
  title: string;
  slug: string;
  description: string | null;
  price: number;
  currency: string;
  listPrice: number;
  savings: number;
  savingsPercent: number;
  courses: BundleCourse[];
  isPublished?: boolean;
  available?: boolean;
  createdAt?: string;
}

export interface Coupon {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  currency: string | null;
  courseId: string | null;
  course?: { id: string; title: string } | null;
  teacherId?: string | null;
  maxRedemptions: number | null;
  redemptionsCount: number;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export const bundles = {
  mine: () => api.get<Paginated<Bundle>>('/bundles/mine', { limit: 50 }),
  create: (body: { title: string; description?: string; price: number; courseIds: string[]; isPublished?: boolean }) =>
    api.post<Bundle>('/bundles', body),
  update: (id: string, body: { title?: string; description?: string; price?: number; courseIds?: string[]; isPublished?: boolean }) =>
    api.patch<Bundle>(`/bundles/${id}`, body),
  remove: (id: string) => api.del<void>(`/bundles/${id}`),
};

export const coupons = {
  list: (courseId?: string) => api.get<Paginated<Coupon>>('/coupons', { limit: 50, ...(courseId ? { courseId } : {}) }),
  create: (body: { code: string; type: CouponType; value: number; currency?: string; courseId?: string; maxRedemptions?: number; expiresAt?: string }) =>
    api.post<Coupon>('/coupons', body),
  update: (id: string, body: { isActive?: boolean; maxRedemptions?: number; expiresAt?: string }) =>
    api.patch<Coupon>(`/coupons/${id}`, body),
  remove: (id: string) => api.del<void>(`/coupons/${id}`),
};

export type PayoutMethod = 'bank_transfer' | 'instapay' | 'mobile_wallet';
export type PayoutStatus = 'requested' | 'processing' | 'paid' | 'rejected' | 'cancelled';
export type EarningType = 'sale' | 'refund' | 'subscription' | 'subscription_refund' | 'affiliate' | 'affiliate_refund';
export type EarningState = 'pending' | 'available' | 'in_payout' | 'paid_out' | 'on_hold';

export interface EarningsBalance {
  currency: string;
  pending: number;
  available: number;
  inPayout: number;
  paidOut: number;
  grossSales: number;
  refunded: number;
  affiliateCommissions: number;
  subscriptionShares: number;
  affiliateCommissionsOnSales: number;
  platformFees: number;
  netEarnings: number;
  nextAvailableAt: string | null;
}

export interface EarningsSummary {
  balances: EarningsBalance[];
  openPayouts: { id: string; status: PayoutStatus; currency: string; amount: number; createdAt: string }[];
  hasPayoutAccount: boolean;
  payoutsBlockedUntil: string | null;
  rules: { platformFeePercent: number; holdDays: number; minimumPayout: number; accountChangeCooldownHours: number };
}

export interface EarningEntry {
  id: string;
  type: EarningType;
  courseId: string | null;
  courseTitle: string;
  currency: string;
  gross: number;
  platformFee: number;
  net: number;
  feePercent: number;
  availableAt: string;
  createdAt: string;
  orderId: string | null;
  state: EarningState;
}

export interface PayoutAccount {
  id: string;
  method: PayoutMethod;
  accountName: string;
  accountNumber: string;
  bankName: string | null;
  destinationUpdatedAt: string;
}

export interface Payout {
  id: string;
  status: PayoutStatus;
  currency: string;
  amount: number;
  destination: { method?: PayoutMethod; accountName?: string; accountNumber?: string; bankName?: string | null };
  reference: string | null;
  note: string | null;
  createdAt: string;
  processedAt: string | null;
}

export const earnings = {
  summary: () => api.get<EarningsSummary>('/earnings/me'),
  entries: (page = 1) => api.get<Paginated<EarningEntry>>('/earnings/me/entries', { page, limit: 20 }),
  account: () => api.get<PayoutAccount>('/payouts/account'),
  saveAccount: (body: { method: PayoutMethod; accountName: string; accountNumber: string; bankName?: string }) =>
    api.put<PayoutAccount>('/payouts/account', body),
  payouts: (page = 1) => api.get<Paginated<Payout>>('/payouts/me', { page, limit: 20 }),
  request: (currency = 'EGP') => api.post<Payout>('/payouts', { currency }),
  cancel: (id: string) => api.post<Payout>(`/payouts/${id}/cancel`),
};

export const analytics = {
  overview: (refresh = false) => api.get<AnalyticsOverview>('/analytics/overview', refresh ? { refresh: 'true' } : undefined),
  course: (courseId: string, refresh = false) =>
    api.get<AnalyticsCourse>(`/analytics/courses/${courseId}`, refresh ? { refresh: 'true' } : undefined),
};

export const dashboards = {
  instructor: () => api.get<InstructorDashboard>('/dashboard/instructor'),
  admin: () => api.get<AdminDashboard>('/dashboard/admin'),
  courseAnalytics: (courseId: string) => api.get<CourseAnalytics>(`/analytics/courses/${courseId}`),
};

export const administration = {
  users: (q?: Query) => api.get<Paginated<User>>('/users', q),
  user: (id: string) => api.get<User>(`/users/${id}`),
  suspend: (id: string, reason: string) => api.post<User>(`/users/${id}/suspend`, { reason }),
  unsuspend: (id: string) => api.post<User>(`/users/${id}/unsuspend`),
  changeRole: (id: string, role: Role) => api.patch<User>(`/users/${id}/role`, { role }),
  changeEmail: (id: string, body: { email: string; reason: string }) => api.patch<User>(`/users/${id}/email`, body),
  remove: (id: string) => api.del<void>(`/users/${id}`),
  recover: (id: string) => api.post<User>(`/users/${id}/recover`),
  resetTwoFactor: (id: string) => api.post<void>(`/auth/2fa/reset/${id}`),
  orders: (q?: Query) => api.get<Paginated<Order>>('/orders', q),
  order: (id: string) => api.get<Order>(`/orders/${id}`),
  resolveAttention: (id: string, note: string) => api.post<Order>(`/orders/${id}/attention/resolve`, { note }),
  refundOrder: (id: string, body: { reason: string; manual?: boolean }) =>
    api.post<Order>(`/orders/${id}/refund`, body),
  refundRequests: (q?: Query) => api.get<Paginated<AdminRefundRequest>>('/admin/refund-requests', q),
  home: () => api.get<{ banners: HomeBanner[]; featured: FeaturedEntry[] }>('/admin/home'),
  createBanner: (body: {
    title: string;
    subtitle?: string;
    imageUrl: string;
    linkType?: string;
    linkTarget?: string;
    locale?: string;
    position?: number;
    isActive?: boolean;
    startsAt?: string;
    endsAt?: string;
  }) => api.post<HomeBanner>('/admin/banners', body),
  updateBanner: (id: string, body: Record<string, unknown>) => api.patch<HomeBanner>(`/admin/banners/${id}`, body),
  deleteBanner: (id: string) => api.del<void>(`/admin/banners/${id}`),
  setFeatured: (courseIds: string[]) => api.put<unknown>('/admin/featured-courses', { courseIds }),
  uploadImage: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api.form<{ url: string }>('/uploads', form);
  },
  refundRequest: (id: string) => api.get<AdminRefundRequest>(`/admin/refund-requests/${id}`),
  approveRefund: (id: string, body: { note?: string; manual?: boolean }) =>
    api.post<AdminRefundRequest>(`/admin/refund-requests/${id}/approve`, body),
  rejectRefund: (id: string, body: { note: string }) =>
    api.post<AdminRefundRequest>(`/admin/refund-requests/${id}/reject`, body),
  payoutQueue: (q?: Query) => api.get<Paginated<AdminPayout>>('/admin/payouts', q),
  reports: (q?: Query) => api.get<Paginated<AdminReport>>('/admin/reports', q),
  auditLogs: (q?: Query) => api.get<Paginated<AuditEntry>>('/admin/audit-logs', q),
  featureFlags: () => api.get<FeatureFlag[]>('/admin/feature-flags'),
  saveFlag: (key: string, body: { enabled: boolean; rolloutPercent?: number; roles?: string[]; note?: string }) =>
    api.put<FeatureFlag>(`/admin/feature-flags/${key}`, body),
  clearFlag: (key: string) => api.del<void>(`/admin/feature-flags/${key}`),
  affiliates: (q?: Query) => api.get<Paginated<AdminAffiliate>>('/admin/affiliates', q),
  subscriptionPlans: () => api.get<SubscriptionPlan[]>('/admin/subscription-plans'),
  createPlan: (body: { name: string; description?: string; interval: 'month' | 'year'; price: number; currency?: string; isActive?: boolean }) =>
    api.post<SubscriptionPlan>('/admin/subscription-plans', body),
  updatePlan: (id: string, body: { name?: string; description?: string; interval?: 'month' | 'year'; price?: number; currency?: string; isActive?: boolean }) =>
    api.patch<SubscriptionPlan>(`/admin/subscription-plans/${id}`, body),
  updateAffiliate: (userId: string, body: { commissionPercent?: number | null; isActive?: boolean; note?: string | null }) =>
    api.patch<AdminAffiliate>(`/admin/affiliates/${userId}`, body),
  categories: () => api.get<AdminCategory[]>('/categories'),
  createCategory: (body: { name: string; nameAr?: string; description?: string }) => api.post<AdminCategory>('/categories', body),
  updateCategory: (id: string, body: { name?: string; nameAr?: string; description?: string }) => api.patch<AdminCategory>(`/categories/${id}`, body),
  removeCategory: (id: string) => api.del<void>(`/categories/${id}`),
  startPayout: (id: string) => api.post<AdminPayout>(`/admin/payouts/${id}/start`),
  payPayout: (id: string, body: { reference: string; note?: string }) =>
    api.post<AdminPayout>(`/admin/payouts/${id}/pay`, body),
  rejectPayout: (id: string, body: { reason: string }) => api.post<AdminPayout>(`/admin/payouts/${id}/reject`, body),
  resolveReport: (id: string, body: { action: 'dismiss' | 'remove_content' | 'suspend_user'; note?: string }) =>
    api.post<void>(`/admin/reports/${id}/resolve`, body),
  approveCourse: (id: string) => api.post<Course>(`/courses/${id}/approve`),
  rejectCourse: (id: string, reason: string) => api.post<Course>(`/courses/${id}/reject`, { reason }),
};

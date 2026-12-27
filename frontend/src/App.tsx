import { Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from './components/ui';
import { RequireAuth } from './lib/auth';
import { StudentShell } from './layouts/StudentShell';
import { ConsoleShell } from './layouts/ConsoleShell';
import { LoginPage, SignupPage } from './pages/Auth';
import { HomePage } from './pages/Home';
import { SearchPage } from './pages/Search';
import { CourseDetailPage } from './pages/CourseDetail';
import { CourseNotesPage } from './pages/CourseNotes';
import { DevicesPage } from './pages/Devices';
import { AllowNotificationsPage } from './pages/AllowNotifications';
import { CourseAnnouncementsPage } from './pages/Announcements';
import { CheckoutPage } from './pages/Checkout';
import { PaymentResultPage } from './pages/PaymentResult';
import { OrderDetailPage, OrdersPage } from './pages/Orders';
import { MyLearningPage } from './pages/MyLearning';
import { ForgotPasswordPage, NotFoundPage, NotificationsPage, ProfilePage } from './pages/Misc';
import { CurriculumPage, LessonPage } from './pages/Learn';
import { InstructorDashboardPage } from './pages/instructor/Dashboard';
import { InstructorCoursesPage } from './pages/instructor/Courses';
import { CourseEditorPage } from './pages/instructor/CourseEditor';
import { CurriculumBuilderPage } from './pages/instructor/CurriculumBuilder';
import { LessonEditorPage } from './pages/instructor/LessonEditor';
import { AssignmentEditorPage } from './pages/instructor/AssignmentEditor';
import { SubmitForReviewPage } from './pages/instructor/SubmitForReview';
import { SubmissionReviewPage } from './pages/instructor/SubmissionReview';
import { InstructorLivePage } from './pages/instructor/LiveSessions';
import { LiveSessionAttendancePage } from './pages/instructor/LiveSessionAttendance';
import { InstructorAnalyticsPage } from './pages/instructor/Analytics';
import { CourseAnalyticsPage } from './pages/instructor/CourseAnalytics';
import { BundlesPage } from './pages/instructor/Bundles';
import { InstructorEarningsPage } from './pages/instructor/Earnings';
import { InstructorPayoutsPage } from './pages/instructor/Payouts';
import { InstructorQuestionsPage } from './pages/instructor/Questions';
import { InstructorAnnouncementsPage } from './pages/instructor/Announcements';
import { InstructorSettingsPage } from './pages/instructor/Settings';
import { CertificatesPage } from './pages/Certificates';
import { CertificateViewPage } from './pages/CertificateView';
import { WishlistPage } from './pages/Wishlist';
import { SubscriptionPage } from './pages/Subscription';
import { AffiliatePage } from './pages/Affiliate';
import { QuizBuilderPage } from './pages/instructor/QuizBuilder';
import { InstructorSubmissionsPage } from './pages/instructor/Submissions';
import { LiveSessionDetailPage, LiveSessionsPage } from './pages/Live';
import { CourseQuestionsPage, QuestionThreadPage } from './pages/Questions';
import { AdminDashboardPage } from './pages/admin/Dashboard';
import { AdminReviewPage } from './pages/admin/Review';
import { AdminUsersPage } from './pages/admin/Users';
import { AdminUserPage } from './pages/admin/UserDetail';
import { AdminOrderDetailPage } from './pages/admin/OrderDetail';
import { AdminSettingsPage } from './pages/admin/Settings';
import { GiftRedeemPage, GiftsSentPage } from './pages/Gifts';
import { AdminOrdersPage } from './pages/admin/Orders';
import { AdminAuditPage } from './pages/admin/Audit';
import { AdminPayoutsPage } from './pages/admin/Payouts';
import { AdminReportsPage } from './pages/admin/Reports';
import { AdminFlagsPage } from './pages/admin/Flags';
import { AdminCategoriesPage } from './pages/admin/Categories';
import { AdminPlansPage } from './pages/admin/Plans';
import { AdminAffiliatesPage } from './pages/admin/Affiliates';
import { ChangeEmailPage, HelpPrivacyPage, LegalPage, UpdateRequiredPage } from './pages/Support';
import { InstructorReviewsPage } from './pages/instructor/Reviews';
import { AdminRefundsPage, AdminRefundDetailPage } from './pages/admin/Refunds';
import { AdminHomeBannersPage, AdminFeaturedPage } from './pages/admin/Home';

export default function App() {
  return (
    <ToastProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/update" element={<UpdateRequiredPage />} />
        <Route path="/certificates/:code" element={<CertificateViewPage />} />

        <Route element={<StudentShell />}>
          <Route index element={<HomePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route
            path="/courses/:slug/questions"
            element={
              <RequireAuth>
                <CourseQuestionsPage />
              </RequireAuth>
            }
          />
          <Route path="/courses/:slug" element={<CourseDetailPage />} />
          <Route
            path="/cart"
            element={
              <RequireAuth>
                <CheckoutPage />
              </RequireAuth>
            }
          />
          <Route
            path="/checkout/result"
            element={
              <RequireAuth>
                <PaymentResultPage />
              </RequireAuth>
            }
          />
          <Route
            path="/orders"
            element={
              <RequireAuth>
                <OrdersPage />
              </RequireAuth>
            }
          />
          <Route
            path="/orders/:id"
            element={
              <RequireAuth>
                <OrderDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/my-learning"
            element={
              <RequireAuth>
                <MyLearningPage />
              </RequireAuth>
            }
          />
          <Route
            path="/learn/:slug"
            element={
              <RequireAuth>
                <CurriculumPage />
              </RequireAuth>
            }
          />
          <Route
            path="/learn/:slug/:lessonId"
            element={
              <RequireAuth>
                <LessonPage />
              </RequireAuth>
            }
          />
          <Route
            path="/live"
            element={
              <RequireAuth>
                <LiveSessionsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/live/:id"
            element={
              <RequireAuth>
                <LiveSessionDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/questions/:id"
            element={
              <RequireAuth>
                <QuestionThreadPage />
              </RequireAuth>
            }
          />
          <Route
            path="/wishlist"
            element={
              <RequireAuth>
                <WishlistPage />
              </RequireAuth>
            }
          />
          <Route
            path="/subscription"
            element={
              <RequireAuth>
                <SubscriptionPage />
              </RequireAuth>
            }
          />
          <Route
            path="/certificates"
            element={
              <RequireAuth>
                <CertificatesPage />
              </RequireAuth>
            }
          />
          <Route
            path="/affiliate"
            element={
              <RequireAuth>
                <AffiliatePage />
              </RequireAuth>
            }
          />
          <Route
            path="/notifications"
            element={
              <RequireAuth>
                <NotificationsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />
          <Route path="/profile/devices" element={<DevicesPage />} />
          <Route path="/profile/email" element={<ChangeEmailPage />} />
          <Route path="/help" element={<HelpPrivacyPage />} />
          <Route path="/legal/:doc" element={<LegalPage />} />
          <Route path="/notifications/allow" element={<AllowNotificationsPage />} />
          <Route path="/gift" element={<GiftRedeemPage />} />
          <Route path="/gifts" element={<GiftsSentPage />} />
          <Route path="/courses/:slug/notes" element={<CourseNotesPage />} />
          <Route path="/courses/:slug/announcements" element={<CourseAnnouncementsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route
          path="/instructor"
          element={
            <RequireAuth roles={['instructor', 'admin']}>
              <ConsoleShell kind="instructor" titleKey="console.instructorTitle" />
            </RequireAuth>
          }
        >
          <Route index element={<InstructorDashboardPage />} />
          <Route path="courses" element={<InstructorCoursesPage />} />
          <Route path="courses/new" element={<CourseEditorPage />} />
          <Route path="courses/:id/edit" element={<CourseEditorPage />} />
          <Route path="courses/:id/curriculum" element={<CurriculumBuilderPage />} />
          <Route path="courses/:courseId/lessons/:lessonId" element={<LessonEditorPage />} />
          <Route path="courses/:courseId/lessons/:lessonId/quiz" element={<QuizBuilderPage />} />
          <Route path="courses/:courseId/lessons/:lessonId/assignment" element={<AssignmentEditorPage />} />
          <Route path="courses/:id/submit" element={<SubmitForReviewPage />} />
          <Route path="submissions" element={<InstructorSubmissionsPage />} />
          <Route path="submissions/:id" element={<SubmissionReviewPage />} />
          <Route path="live" element={<InstructorLivePage />} />
          <Route path="live/:id" element={<LiveSessionAttendancePage />} />
          <Route path="analytics" element={<InstructorAnalyticsPage />} />
          <Route path="analytics/:id" element={<CourseAnalyticsPage />} />
          <Route path="bundles" element={<BundlesPage />} />
          <Route path="earnings" element={<InstructorEarningsPage />} />
          <Route path="payouts" element={<InstructorPayoutsPage />} />
          <Route path="questions" element={<InstructorQuestionsPage />} />
          <Route path="reviews" element={<InstructorReviewsPage />} />
          <Route path="announcements" element={<InstructorAnnouncementsPage />} />
          <Route path="settings" element={<InstructorSettingsPage />} />
        </Route>

        <Route
          path="/admin"
          element={
            <RequireAuth roles={['admin']}>
              <ConsoleShell kind="admin" titleKey="console.adminTitle" />
            </RequireAuth>
          }
        >
          <Route index element={<AdminDashboardPage />} />
          <Route path="review" element={<AdminReviewPage />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="users/:id" element={<AdminUserPage />} />
          <Route path="orders" element={<AdminOrdersPage />} />
          <Route path="orders/:id" element={<AdminOrderDetailPage />} />
          <Route path="refunds" element={<AdminRefundsPage />} />
          <Route path="refunds/:id" element={<AdminRefundDetailPage />} />
          <Route path="home/banners" element={<AdminHomeBannersPage />} />
          <Route path="home/featured" element={<AdminFeaturedPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="audit" element={<AdminAuditPage />} />
          <Route path="payouts" element={<AdminPayoutsPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="flags" element={<AdminFlagsPage />} />
          <Route path="categories" element={<AdminCategoriesPage />} />
          <Route path="plans" element={<AdminPlansPage />} />
          <Route path="affiliates" element={<AdminAffiliatesPage />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}

/**
 * Arabic translations of every user-facing English message.
 *
 * Keys are the English messages exactly as the code writes them; dynamic
 * parts are written {0}, {1}... in the order they appear. A value is either
 * the Arabic template (placeholders reordered freely) or a function receiving
 * the captured parts, for messages whose parameters are enum words that need
 * their own Arabic form.
 *
 * The i18n completeness test fails when a message in the code has no entry
 * here: add the translation next to the new English message.
 */

type Translation = string | ((...params: string[]) => string);

const COURSE_STATUS: Record<string, string> = {
  draft: 'مسودة',
  pending_review: 'قيد المراجعة',
  published: 'منشورة',
  rejected: 'مرفوضة',
  archived: 'مؤرشفة',
};
const COURSE_ACTION: Record<string, string> = {
  submitted: 'إرسال',
  approved: 'اعتماد',
  rejected: 'رفض',
  archived: 'أرشفة',
  restored: 'استعادة',
};
const ORDER_STATUS: Record<string, string> = {
  pending: 'قيد الانتظار',
  paid: 'مدفوع',
  failed: 'فاشل',
  cancelled: 'ملغى',
  refunded: 'مسترد',
};
const PAYOUT_STATUS: Record<string, string> = {
  requested: 'مطلوب',
  processing: 'قيد التنفيذ',
  paid: 'مدفوع',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
};
const PAYOUT_ACTION: Record<string, string> = {
  cancelled: 'إلغاء',
  rejected: 'رفض',
  paid: 'تسجيل دفع',
};
const REPORT_STATUS: Record<string, string> = {
  open: 'مفتوح',
  resolved: 'تم التعامل معه',
  dismissed: 'مرفوض',
};
const REPORT_TARGET: Record<string, string> = {
  course: 'دورة',
  review: 'تقييم',
  question: 'سؤال',
  answer: 'إجابة',
  user: 'مستخدم',
};
const REPORT_TARGET_DEFINITE: Record<string, string> = {
  course: 'الدورة',
  review: 'التقييم',
  question: 'السؤال',
  answer: 'الإجابة',
  user: 'المستخدم',
};
const REPORT_REASON: Record<string, string> = {
  spam: 'محتوى مزعج',
  inappropriate: 'محتوى غير لائق',
  harassment: 'إساءة أو تحرش',
  copyright: 'انتهاك حقوق النشر',
  misleading: 'محتوى مضلل',
  other: 'سبب آخر',
};
const SUBSCRIPTION_INTERVAL: Record<string, string> = {
  month: 'شهري',
  year: 'سنوي',
};

const word = (map: Record<string, string>, value: string) =>
  Object.prototype.hasOwnProperty.call(map, value) ? map[value] : value;

/** Words that appear as parameters of messages without a function of their own. */
export const AR_TERMS: Record<string, string> = {
  ...ORDER_STATUS,
  ...COURSE_STATUS,
  percentage: 'النسبة المئوية',
  fixed: 'القيمة الثابتة',
};

export const AR_MESSAGES: Record<string, Translation> = {
  // ---------------------------------------------------------------- generic
  'Internal server error': 'حدث خطأ في الخادم، حاول مرة أخرى لاحقًا',
  'Too many requests, please try again later':
    'طلبات كثيرة جدًا، حاول مرة أخرى بعد قليل',
  'Resource not found': 'العنصر غير موجود',
  'Resource already exists': 'العنصر موجود بالفعل',
  'Related resource does not exist': 'العنصر المرتبط غير موجود',
  'Invalid identifier or value format': 'صيغة المعرّف أو القيمة غير صحيحة',
  'A required field is missing': 'يوجد حقل مطلوب ناقص',
  'Value violates a constraint': 'القيمة لا تستوفي أحد الشروط',
  Unauthorized: 'يجب تسجيل الدخول',
  'Forbidden resource': 'غير مسموح لك بالوصول إلى هذا المورد',
  'You do not have permission to perform this action':
    'ليس لديك صلاحية للقيام بهذا الإجراء',
  'This feature is not available': 'هذه الميزة غير متاحة',
  'Unknown feature flag': 'مفتاح الميزة غير معروف',
  'Cannot {0} {1}': (method, path) => `المسار ${path} غير موجود (${method})`,
  'Validation failed (uuid is expected)': 'المعرّف غير صالح (يجب أن يكون UUID)',
  'Validation failed (numeric string is expected)':
    'القيمة غير صالحة (يجب أن تكون رقمًا)',
  'File too large': 'حجم الملف أكبر من المسموح',
  'Unexpected field': 'حقل ملف غير متوقع',
  'Too many files': 'عدد الملفات أكبر من المسموح',
  'request entity too large': 'حجم الطلب أكبر من المسموح',
  'Unreachable, running without it: {0}': 'غير متاح، التطبيق يعمل بدونه: {0}',
  'Please reconnect': 'يرجى إعادة الاتصال',
  'courseId is required': 'courseId مطلوب',
  'Enroll in this course first': 'سجّل في هذه الدورة أولًا',
  'Invalid signature': 'التوقيع غير صالح',

  // HTTP status names (the "error" field)
  'Bad Request': 'طلب غير صالح',
  'Payment Required': 'الدفع مطلوب',
  Forbidden: 'غير مسموح',
  'Not Found': 'غير موجود',
  'Method Not Allowed': 'الطريقة غير مسموحة',
  Conflict: 'تعارض',
  Gone: 'لم يعد متاحًا',
  'Payload Too Large': 'حجم الطلب كبير جدًا',
  'Unsupported Media Type': 'نوع المحتوى غير مدعوم',
  'Unprocessable Entity': 'لا يمكن معالجة الطلب',
  'Too Many Requests': 'طلبات كثيرة جدًا',
  'Internal Server Error': 'خطأ في الخادم',
  'Bad Gateway': 'خطأ من خدمة خارجية',
  'Service Unavailable': 'الخدمة غير متاحة',
  Error: 'خطأ',

  // ------------------------------------------------------------------- auth
  'Email already registered': 'البريد الإلكتروني مسجل بالفعل',
  'Account created. Please check your email to activate it.':
    'تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتفعيله.',
  'Invalid or expired activation link':
    'رابط التفعيل غير صالح أو منتهي الصلاحية',
  'Account activated successfully': 'تم تفعيل الحساب بنجاح',
  'If this email is registered and not yet activated, a new link has been sent.':
    'إذا كان هذا البريد مسجلًا ولم يُفعَّل بعد، فقد أرسلنا رابطًا جديدًا.',
  'Invalid email or password': 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
  'Please verify your email before logging in':
    'يرجى تأكيد بريدك الإلكتروني قبل تسجيل الدخول',
  'This account is suspended': 'هذا الحساب موقوف',
  'Invalid or expired refresh token': 'رمز التحديث غير صالح أو منتهي الصلاحية',
  'Logged out successfully': 'تم تسجيل الخروج بنجاح',
  'If this email is registered, a reset code has been sent.':
    'إذا كان هذا البريد مسجلًا، فقد أرسلنا رمز إعادة التعيين.',
  'Invalid or expired code': 'الرمز غير صحيح أو منتهي الصلاحية',
  'Password reset successfully. Please log in again.':
    'تمت إعادة تعيين كلمة المرور بنجاح. يرجى تسجيل الدخول مرة أخرى.',
  'Current password is incorrect': 'كلمة المرور الحالية غير صحيحة',
  'Password changed successfully': 'تم تغيير كلمة المرور بنجاح',
  'Google login is not configured': 'تسجيل الدخول عبر Google غير مُفعَّل',
  'Invalid Google token': 'رمز Google غير صالح',
  'Google account email is not verified':
    'البريد الإلكتروني لحساب Google غير مؤكد',
  'Invalid GitHub token': 'رمز GitHub غير صالح',
  'GitHub account has no verified primary email':
    'حساب GitHub لا يحتوي على بريد أساسي مؤكد',
  'Password must be at least 8 characters': 'يجب ألا تقل كلمة المرور عن 8 أحرف',
  'Password must contain at least one letter':
    'يجب أن تحتوي كلمة المرور على حرف واحد على الأقل',
  'Password must contain at least one number':
    'يجب أن تحتوي كلمة المرور على رقم واحد على الأقل',
  'Code must be 6 digits': 'يجب أن يتكون الرمز من 6 أرقام',
  'Passwords do not match': 'كلمتا المرور غير متطابقتين',
  '{0} must match {1}': '{0} يجب أن يطابق {1}',
  'Invalid or expired token': 'الرمز غير صالح أو منتهي الصلاحية',

  "The refresh cookie only works from the app's own origins":
    'ملف تعريف الارتباط الخاص بالتحديث يعمل فقط من نطاقات التطبيق',
  'Turn on two-factor authentication to continue (POST /auth/2fa/setup)':
    'فعّل التحقق بخطوتين للمتابعة (POST /auth/2fa/setup)',
  'Two-factor authentication is already on': 'التحقق بخطوتين مُفعَّل بالفعل',
  'Start with POST /auth/2fa/setup and scan the QR code':
    'ابدأ بـ POST /auth/2fa/setup وامسح رمز QR',
  'Invalid code': 'الرمز غير صحيح',
  'Two-factor authentication is not on': 'التحقق بخطوتين غير مُفعَّل',
  'Two-factor authentication is required for your role':
    'التحقق بخطوتين إلزامي لدورك',
  'Two-factor authentication turned off': 'تم إيقاف التحقق بخطوتين',
  'The login expired, sign in again':
    'انتهت صلاحية محاولة الدخول، سجّل الدخول مرة أخرى',
  'Too many wrong codes: try again in {0} minutes':
    'رموز خاطئة كثيرة، حاول مرة أخرى بعد {0} دقيقة',
  'Send the code from your authenticator app': 'أرسل الرمز من تطبيق المصادقة',

  'Idempotency-Key must be 8-255 visible characters (e.g. a UUID)':
    'يجب أن يتكون Idempotency-Key من 8 إلى 255 حرفًا مرئيًا (مثل UUID)',
  'This Idempotency-Key was already used for a different request':
    'مفتاح Idempotency-Key هذا استُخدم بالفعل لطلب مختلف',
  'A request with this Idempotency-Key is still being processed':
    'طلب بنفس Idempotency-Key لا يزال قيد التنفيذ',

  // ------------------------------------------------------------- categories
  'Category not found': 'التصنيف غير موجود',
  'Category deleted successfully': 'تم حذف التصنيف بنجاح',
  'Category with this name already exists': 'يوجد تصنيف بهذا الاسم بالفعل',

  // ---------------------------------------------------------------- courses
  'Course not found': 'الدورة غير موجودة',
  'Course {0} not found': 'الدورة {0} غير موجودة',
  'The course is under review and cannot be edited right now':
    'الدورة قيد المراجعة ولا يمكن تعديلها الآن',
  'teacherId can only be set by an admin': 'لا يحدد teacherId إلا المشرف',
  'teacherId can only be changed by an admin': 'لا يغيّر teacherId إلا المشرف',
  'Students are enrolled in this course — archive it instead of deleting it':
    'يوجد طلاب مسجلون في هذه الدورة، قم بأرشفتها بدلًا من حذفها',
  'Course deleted successfully': 'تم حذف الدورة بنجاح',
  'Deleted course not found': 'الدورة المحذوفة غير موجودة',
  'This course was taken down by the moderation team and can only be restored by an admin':
    'أوقف فريق المراجعة هذه الدورة، ولا يستعيدها إلا المشرف',
  'A {0} course cannot be {1}': (status, action) =>
    `لا يمكن ${word(COURSE_ACTION, action)} دورة حالتها «${word(COURSE_STATUS, status)}»`,
  'Teacher not found': 'المدرّس غير موجود',
  'Selected user is not an instructor': 'المستخدم المختار ليس مدرّسًا',
  'language must be a 2-letter code': 'يجب أن تكون اللغة رمزًا من حرفين',
  'Instructor not found': 'المدرّس غير موجود',
  'Course is not ready for review': 'الدورة ليست جاهزة للمراجعة',
  'Add a description of at least 50 characters': 'أضف وصفًا لا يقل عن 50 حرفًا',
  'Choose a category': 'اختر تصنيفًا',
  'Add at least one lesson': 'أضف درسًا واحدًا على الأقل',
  'Lesson "{0}" has no video': 'الدرس «{0}» ليس له فيديو',
  'Lesson "{0}" has no content': 'الدرس «{0}» ليس له محتوى',
  'Quiz "{0}" has no questions': 'الاختبار «{0}» ليس به أسئلة',
  'You can only edit your own courses': 'يمكنك تعديل دوراتك فقط',
  'You can only delete your own courses': 'يمكنك حذف دوراتك فقط',
  'You can only archive your own courses': 'يمكنك أرشفة دوراتك فقط',
  'You can only restore your own courses': 'يمكنك استعادة دوراتك فقط',
  'You can only submit your own courses': 'يمكنك إرسال دوراتك فقط',
  'Only the course instructor can see its students':
    'لا يرى طلاب الدورة إلا مدرّسها',

  // ------------------------------------------------------ lessons, sections
  'Move or delete the lessons of this section first':
    'انقل دروس هذا القسم أو احذفها أولًا',
  'Section deleted': 'تم حذف القسم',
  'sections must list every section of the course exactly once':
    'يجب أن تحتوي sections على كل أقسام الدورة مرة واحدة فقط',
  'lessonIds must list every lesson of the course exactly once':
    'يجب أن تحتوي lessonIds على كل دروس الدورة مرة واحدة فقط',
  'Section not found': 'القسم غير موجود',
  'publicId is not valid': 'قيمة publicId غير صالحة',
  'Lesson not found': 'الدرس غير موجود',
  'Enroll in this course to access this lesson':
    'سجّل في هذه الدورة للوصول إلى هذا الدرس',
  'Only video lessons can have a video':
    'دروس الفيديو فقط هي التي يمكن أن تحتوي على فيديو',
  'Target section belongs to another course': 'القسم المستهدف تابع لدورة أخرى',
  'This video was not uploaded for this lesson':
    'هذا الفيديو لم يُرفع لهذا الدرس',
  'Lesson deleted successfully': 'تم حذف الدرس بنجاح',
  'The lesson does not belong to this course': 'الدرس لا ينتمي إلى هذه الدورة',
  'Resource deleted': 'تم حذف المرفق',
  'Pass the quiz to complete this lesson': 'اجتز الاختبار لإكمال هذا الدرس',
  'You are not enrolled in this course': 'أنت غير مسجل في هذه الدورة',

  // ---------------------------------------------------------------- quizzes
  'Question {0}: a correct answer points to a missing option':
    'السؤال {0}: إحدى الإجابات الصحيحة تشير إلى اختيار غير موجود',
  'Quiz not found': 'الاختبار غير موجود',
  'Enroll in this course to take the quiz': 'سجّل في هذه الدورة لأداء الاختبار',
  'This quiz has no questions yet': 'هذا الاختبار ليس به أسئلة بعد',
  'Unknown question {0}': 'سؤال غير معروف {0}',
  'This lesson is not a quiz': 'هذا الدرس ليس اختبارًا',

  // ------------------------------------------------------------- enrollment
  'This course must be purchased before enrolling':
    'يجب شراء هذه الدورة قبل التسجيل فيها',
  'You cannot enroll in your own course': 'لا يمكنك التسجيل في دورتك',
  'You are already enrolled in this course': 'أنت مسجل في هذه الدورة بالفعل',
  'Enrollment not found': 'التسجيل غير موجود',
  'Enrollment cancelled': 'تم إلغاء التسجيل',
  'You can only cancel your own enrollment': 'يمكنك إلغاء تسجيلك فقط',

  // ---------------------------------------------------------- certificates
  'Certificate not found': 'الشهادة غير موجودة',

  // -------------------------------------------------------------- coupons
  'A percentage coupon cannot exceed 100':
    'لا يمكن أن يزيد كوبون النسبة عن 100',
  'The course is priced in {0}': 'سعر الدورة بعملة {0}',
  'courseId is required (only admins can create site-wide coupons)':
    'courseId مطلوب (المشرفون فقط يمكنهم إنشاء كوبونات لكل المنصة)',
  'This coupon code is already taken': 'كود الكوبون مستخدم بالفعل',
  'This coupon was already used — deactivate it instead':
    'هذا الكوبون استُخدم بالفعل، قم بتعطيله بدلًا من حذفه',
  'Coupon deleted': 'تم حذف الكوبون',
  'Coupon not found': 'الكوبون غير موجود',
  'Invalid coupon code': 'كود الكوبون غير صالح',
  'code must be 3-40 letters, digits, - or _':
    'يجب أن يتكون الكود من 3 إلى 40 حرفًا أو رقمًا أو - أو _',
  'expiresAt must be in the future': 'يجب أن يكون تاريخ الانتهاء في المستقبل',
  'This coupon has been fully redeemed': 'نفدت استخدامات هذا الكوبون',
  'This coupon does not apply to the selected courses':
    'هذا الكوبون لا ينطبق على الدورات المختارة',
  'Invalid or expired coupon': 'الكوبون غير صالح أو منتهي الصلاحية',
  'This coupon only applies to {0} prices':
    'هذا الكوبون ينطبق فقط على الأسعار بعملة {0}',
  'You have already used this coupon': 'لقد استخدمت هذا الكوبون من قبل',
  'You can only create coupons for your own courses':
    'يمكنك إنشاء كوبونات لدوراتك فقط',
  'You can only manage coupons of your own courses':
    'يمكنك إدارة كوبونات دوراتك فقط',

  // -------------------------------------------------------------- bundles
  'Bundle deleted': 'تم حذف الباقة',
  'Bundle not found': 'الباقة غير موجودة',
  'You can only manage your own bundles': 'يمكنك إدارة باقاتك فقط',
  'A bundle can only contain your own courses':
    'الباقة يمكن أن تحتوي على دوراتك فقط',
  'All courses in a bundle must use the same currency':
    'يجب أن تكون كل دورات الباقة بنفس العملة',
  'Free courses cannot be in a bundle': 'لا يمكن إضافة دورات مجانية إلى باقة',
  "The bundle price must be lower than the courses' total ({0} {1})":
    'يجب أن يكون سعر الباقة أقل من إجمالي أسعار الدورات ({0} {1})',
  'Add at least one course or bundle': 'أضف دورة أو باقة واحدة على الأقل',
  'You already own every course in "{0}"': 'أنت تملك بالفعل كل دورات «{0}»',

  // -------------------------------------------------------- subscriptions
  'Subscription plan not found': 'خطة الاشتراك غير موجودة',
  'This plan was already sold: create a new plan to change its price or interval':
    'تم بيع هذه الخطة بالفعل، أنشئ خطة جديدة لتغيير سعرها أو مدتها',
  'Your subscription ends soon': 'اشتراكك ينتهي قريبًا',
  'Your subscription ends on {0}. Renew it to keep your subscription courses.':
    'ينتهي اشتراكك في {0}. جدّده لتحتفظ بدورات الاشتراك.',

  // --------------------------------------------------------------- orders
  'Invalid phone number': 'رقم الهاتف غير صالح',
  'This payment method is not available (available: {0})':
    'طريقة الدفع هذه غير متاحة (المتاح: {0})',
  'Online payments are not enabled': 'الدفع الإلكتروني غير مُفعَّل',
  'A phone number is required to pay (add it to your profile or send "phone")':
    'رقم الهاتف مطلوب للدفع (أضفه إلى ملفك الشخصي أو أرسل "phone")',
  "This payment method can't take payments in {0}":
    'طريقة الدفع هذه لا تقبل المدفوعات بعملة {0}',
  "This payment method can't take payments in {0} (other methods: {1})":
    'طريقة الدفع هذه لا تقبل المدفوعات بعملة {0} (طرق أخرى: {1})',
  'Order not found': 'الطلب غير موجود',
  'A {0} order cannot be cancelled': (status) =>
    `لا يمكن إلغاء طلب حالته «${word(ORDER_STATUS, status)}»`,
  'Only paid orders can be refunded': 'لا يمكن استرداد إلا الطلبات المدفوعة',
  'A refund is already in progress at the payment provider. Once it shows as refunded there, record it with "manual": true':
    'يوجد استرداد جارٍ بالفعل لدى مزود الدفع. عندما يظهر مستردًا هناك، سجّله باستخدام "manual": true',
  'This order can\'t be refunded automatically. Refund it with the payment provider, then record it with "manual": true':
    'لا يمكن استرداد هذا الطلب تلقائيًا. نفّذ الاسترداد لدى مزود الدفع، ثم سجّله باستخدام "manual": true',
  'The payment provider is unavailable, please try again':
    'مزود الدفع غير متاح، حاول مرة أخرى',
  'The order has no payment transaction': 'لا توجد عملية دفع لهذا الطلب',
  'The refund was refused: {0}': 'تم رفض الاسترداد: {0}',
  'Could not check the transaction': 'تعذر التحقق من عملية الدفع',
  'You own "{0}"': 'أنت تملك «{0}» بالفعل',
  '"{0}" is free — enroll directly instead': '«{0}» مجانية، سجّل فيها مباشرة',
  'You are already enrolled in "{0}"': 'أنت مسجل بالفعل في «{0}»',
  'All courses in one order must use the same currency':
    'يجب أن تكون كل دورات الطلب الواحد بنفس العملة',
  'Added to wishlist': 'تمت الإضافة إلى المفضلة',
  'Removed from wishlist': 'تمت الإزالة من المفضلة',

  // ---------------------------------------------------------- discussions
  'Question not found': 'السؤال غير موجود',
  'You can only edit your own questions': 'يمكنك تعديل أسئلتك فقط',
  'You cannot delete this question': 'لا يمكنك حذف هذا السؤال',
  'Question deleted': 'تم حذف السؤال',
  'Answer not found': 'الإجابة غير موجودة',
  'You cannot delete this answer': 'لا يمكنك حذف هذه الإجابة',
  'Answer deleted': 'تم حذف الإجابة',
  'Only the author of the question or the instructor can accept an answer':
    'لا يقبل الإجابة إلا صاحب السؤال أو المدرّس',
  'Enroll in this course to join the discussion':
    'سجّل في هذه الدورة للمشاركة في النقاش',

  // -------------------------------------------------------------- reviews
  'Only enrolled students can review this course':
    'لا يقيّم هذه الدورة إلا الطلاب المسجلون فيها',
  'You have already reviewed this course': 'لقد قيّمت هذه الدورة من قبل',
  'Review not found': 'التقييم غير موجود',
  'You can only edit your own review': 'يمكنك تعديل تقييمك فقط',
  'You can only delete your own review': 'يمكنك حذف تقييمك فقط',
  'Review deleted successfully': 'تم حذف التقييم بنجاح',

  // ----------------------------------------------------------- moderation
  'Reported item not found': 'العنصر المُبلَّغ عنه غير موجود',
  'You cannot report your own content': 'لا يمكنك الإبلاغ عن محتواك',
  'You already reported this': 'لقد أبلغت عن هذا بالفعل',
  'You reported this recently and the moderation team found no violation':
    'أبلغت عن هذا مؤخرًا ولم يجد فريق المراجعة مخالفة',
  'Report not found': 'البلاغ غير موجود',
  'This report is already {0}': (status) =>
    `هذا البلاغ حالته «${word(REPORT_STATUS, status)}» بالفعل`,
  'Accounts are handled with "suspend_user"':
    'يتم التعامل مع الحسابات باستخدام "suspend_user"',
  'The author of this item is unknown': 'صاحب هذا العنصر غير معروف',

  // --------------------------------------------------------------- users
  'User not found': 'المستخدم غير موجود',
  'You cannot change your own role': 'لا يمكنك تغيير دورك بنفسك',
  'You cannot delete your own account here': 'لا يمكنك حذف حسابك من هنا',
  'User deleted successfully': 'تم حذف المستخدم بنجاح',
  'Admins cannot close their own account: ask another admin':
    'لا يمكن للمشرف إغلاق حسابه بنفسه، اطلب ذلك من مشرف آخر',
  'Wrong password': 'كلمة المرور غير صحيحة',
  'Your account was closed': 'تم إغلاق حسابك',
  'Deleted user not found': 'المستخدم المحذوف غير موجود',
  'Another account uses this email now: the account cannot be recovered':
    'يستخدم حساب آخر هذا البريد الآن، لذلك لا يمكن استعادة الحساب',
  'You cannot suspend your own account': 'لا يمكنك إيقاف حسابك',
  'Admins cannot be suspended: change their role first':
    'لا يمكن إيقاف المشرف، غيّر دوره أولًا',
  'This account is already suspended': 'هذا الحساب موقوف بالفعل',
  'This account is not suspended': 'هذا الحساب غير موقوف',

  // -------------------------------------------------------- notifications
  'Notification not found': 'الإشعار غير موجود',
  'Notification marked as read': 'تم تعليم الإشعار كمقروء',
  'All notifications marked as read': 'تم تعليم كل الإشعارات كمقروءة',
  'Notification deleted': 'تم حذف الإشعار',

  // -------------------------------------------------------------- payouts
  'No payout details yet': 'لم تُضف بيانات تحويل الأرباح بعد',
  'Add your payout details first (PUT /payouts/account)':
    'أضف بيانات تحويل الأرباح أولًا (PUT /payouts/account)',
  'Your payout details changed recently: payouts can be requested again from {0}':
    'تم تغيير بيانات تحويل أرباحك مؤخرًا، يمكنك طلب السحب مرة أخرى بداية من {0}',
  'You already have a {0} payout waiting to be processed':
    'لديك بالفعل طلب سحب بعملة {0} في انتظار التنفيذ',
  'Your available balance ({0} {1}) is below the minimum payout of {2} {3}':
    'رصيدك المتاح ({0} {1}) أقل من الحد الأدنى للسحب {2} {3}',
  'Payout not found': 'طلب السحب غير موجود',
  "A {0} payout can't be started": (status) =>
    `لا يمكن بدء تنفيذ طلب سحب حالته «${word(PAYOUT_STATUS, status)}»`,
  'Start the payout first (POST /admin/payouts/:id/start), send the money, then record it':
    'ابدأ تنفيذ طلب السحب أولًا (POST /admin/payouts/:id/start)، ثم حوّل المبلغ، ثم سجّله',
  "A {0} payout can't be paid": (status) =>
    `لا يمكن تسجيل دفع طلب سحب حالته «${word(PAYOUT_STATUS, status)}»`,
  'This payout is being processed by an admin and can no longer be cancelled':
    'يتم تنفيذ طلب السحب بواسطة مشرف ولم يعد من الممكن إلغاؤه',
  "A {0} payout can't be {1}": (status, action) =>
    `لا يمكن ${word(PAYOUT_ACTION, action)} طلب سحب حالته «${word(PAYOUT_STATUS, status)}»`,
  'accountNumber is not a valid IBAN (check the digits)':
    'رقم الحساب ليس IBAN صالحًا (راجع الأرقام)',
  'accountNumber must be an IBAN (e.g. EG38...) or a bank account number':
    'يجب أن يكون رقم الحساب IBAN (مثل EG38...) أو رقم حساب بنكي',
  'This payout was just changed, reload it':
    'تم تعديل طلب السحب للتو، أعد تحميله',
  'You cannot process your own payout: ask another admin':
    'لا يمكنك تنفيذ طلب السحب الخاص بك، اطلب ذلك من مشرف آخر',
  'The instructor account was deleted: reject this payout':
    'تم حذف حساب المدرّس، ارفض طلب السحب هذا',
  'This instructor is suspended: lift the suspension or reject the payout':
    'هذا المدرّس موقوف، ارفع الإيقاف أو ارفض طلب السحب',
  'bankName is required for bank transfers': 'اسم البنك مطلوب للتحويل البنكي',
  'accountNumber must be an InstaPay address (name@instapay) or a mobile number':
    'يجب أن يكون الحساب عنوان إنستاباي (name@instapay) أو رقم هاتف محمول',
  'accountNumber must be the wallet mobile number (01xxxxxxxxx)':
    'يجب أن يكون الحساب رقم المحفظة (01xxxxxxxxx)',

  // -------------------------------------------------------------- uploads
  'A file is required (field name: "file")': 'الملف مطلوب (اسم الحقل: "file")',
  'Unsupported file type. Allowed: {0}': 'نوع الملف غير مدعوم. المسموح: {0}',
  'File storage is not configured': 'تخزين الملفات غير مُفعَّل',
  'File upload failed': 'فشل رفع الملف',
  'Could not verify the upload': 'تعذر التحقق من الملف المرفوع',
  'Video not found in storage: upload it with the signed parameters first':
    'الفيديو غير موجود في التخزين، ارفعه أولًا باستخدام البيانات الموقّعة',
  'The video is larger than {0} MB': 'حجم الفيديو أكبر من {0} ميجابايت',

  // ------------------------------------------------ in-app notifications
  'Course waiting for review': 'دورة في انتظار المراجعة',
  '"{0}" was submitted for review.': 'تم إرسال «{0}» للمراجعة.',
  'Order needs attention': 'طلب يحتاج إلى متابعة',
  'Order {0}: {1}': 'الطلب {0}: {1}',
  'Payout requested': 'طلب سحب جديد',
  'An instructor requested a payout of {0} {1}.':
    'طلب أحد المدرّسين سحب {0} {1}.',
  'Payout sent 💸': 'تم تحويل أرباحك 💸',
  '{0} {1} was sent to you (reference {2}).':
    'تم تحويل {0} {1} إليك (المرجع {2}).',
  'Payout not processed': 'لم يتم تنفيذ طلب السحب',
  'Your payout of {0} {1} was not processed: {2}':
    'لم يتم تنفيذ طلب سحب {0} {1}: {2}',
  'New report': 'بلاغ جديد',
  'A {0} was reported ({1}).': (target, reason) =>
    `تم الإبلاغ عن ${word(REPORT_TARGET, target)} (${word(REPORT_REASON, reason)}).`,
  'Thanks for your report': 'شكرًا على بلاغك',
  'We reviewed the {0} you reported and found no violation.': (target) =>
    `راجعنا ${word(REPORT_TARGET_DEFINITE, target)} الذي أبلغت عنه ولم نجد مخالفة.`,
  'We reviewed the {0} you reported and took action.': (target) =>
    `راجعنا ${word(REPORT_TARGET_DEFINITE, target)} الذي أبلغت عنه واتخذنا الإجراء المناسب.`,
  'Course published': 'تم نشر الدورة',
  '"{0}" was approved and is now live.': 'تم اعتماد «{0}» وهي متاحة الآن.',
  'Course needs changes': 'الدورة تحتاج إلى تعديلات',
  '"{0}" was not approved: {1}': 'لم يتم اعتماد «{0}»: {1}',
  'Enrollment confirmed': 'تم تأكيد التسجيل',
  'You are now enrolled in "{0}".': 'أنت الآن مسجل في «{0}».',
  'New student': 'طالب جديد',
  'A new student enrolled in "{0}".': 'سجّل طالب جديد في «{0}».',
  'New lesson available': 'درس جديد متاح',
  '"{0}" was added to "{1}".': 'تمت إضافة «{0}» إلى «{1}».',
  'New review': 'تقييم جديد',
  'Your course "{0}" received a {1}-star review.':
    'حصلت دورتك «{0}» على تقييم {1} من 5 نجوم.',
  'Course completed 🎉': 'أكملت الدورة 🎉',
  'Congratulations! You finished "{0}".': 'تهانينا! لقد أنهيت «{0}».',
  'Payment received': 'تم استلام الدفع',
  'Thank you! You now have access to {0}.':
    'شكرًا لك! أصبح لديك الآن وصول إلى {0}.',
  'New sale 💰': 'عملية بيع جديدة 💰',
  '"{0}" was purchased ({1} {2}).': 'تم شراء «{0}» ({1} {2}).',
  'Order refunded': 'تم استرداد الطلب',
  'Your order of {0} {1} was refunded.': 'تم استرداد طلبك بقيمة {0} {1}.',
  'Your certificate is ready': 'شهادتك جاهزة',
  'Download your certificate for "{0}" (ID {1}).':
    'حمّل شهادتك لدورة «{0}» (رقم {1}).',
  'New question': 'سؤال جديد',
  'A student asked "{0}" in "{1}".': 'سأل أحد الطلاب «{0}» في «{1}».',
  'New answer': 'إجابة جديدة',
  'Your question "{0}" has a new answer.': 'يوجد إجابة جديدة على سؤالك «{0}».',
  'Reported for {0}': (reason) =>
    `تم الإبلاغ بسبب: ${word(REPORT_REASON, reason)}`,
  'paid for {0} course(s) the buyer already owned through another order — consider refunding it':
    'تم الدفع مقابل {0} دورة يملكها المشتري بالفعل من طلب آخر — فكّر في استرداد المبلغ',
  'paid for {0} course(s) deleted in the meantime — recover the course or refund the order':
    'تم الدفع مقابل {0} دورة حُذفت في الأثناء — استعد الدورة أو استرد الطلب',
  'partial refund at Stripe ({0} {1}); the order was left as is':
    'استرداد جزئي في Stripe ({0} {1})، ولم يتغير الطلب',

  // -------------------------------------------------------- live sessions
  'Live session not found': 'الجلسة المباشرة غير موجودة',
  'Only the course instructor can manage its live sessions':
    'مدرّس الدورة فقط يمكنه إدارة جلساتها المباشرة',
  'A live session must start in the future':
    'يجب أن يكون موعد بدء الجلسة المباشرة في المستقبل',
  'A live session can be scheduled up to a year ahead':
    'يمكن جدولة الجلسة المباشرة قبل موعدها بسنة كحد أقصى',
  'A meeting link can only be set with provider "link"':
    'لا يمكن تحديد رابط الاجتماع إلا مع المزوّد "link"',
  'A meeting link (joinUrl) is required for provider "link"':
    'رابط الاجتماع (joinUrl) مطلوب مع المزوّد "link"',
  'The "{0}" provider is not configured on this platform':
    'المزوّد "{0}" غير مُعدّ على هذه المنصة',
  'The meeting provider is unavailable, please try again':
    'مزوّد الاجتماعات غير متاح، حاول مرة أخرى',
  'This live session was cancelled': 'تم إلغاء هذه الجلسة المباشرة',
  'This live session is already over': 'انتهت هذه الجلسة المباشرة بالفعل',
  'This live session is over: only its title, description and recording can change':
    'انتهت هذه الجلسة المباشرة: يمكن تعديل عنوانها ووصفها وتسجيلها فقط',
  'Your subscription has ended: renew it to join this live session':
    'انتهى اشتراكك: جدّده لتنضم إلى هذه الجلسة المباشرة',
  'Enroll in the course to join its live sessions':
    'سجّل في الدورة لتنضم إلى جلساتها المباشرة',
  'You can join from {0} minutes before the start':
    'يمكنك الانضمام قبل موعد البدء بـ {0} دقيقة',
  'New live session': 'جلسة مباشرة جديدة',
  '"{0}" of "{1}" is scheduled for {2}.':
    'تمت جدولة الجلسة «{0}» في دورة «{1}» يوم {2}.',
  'Live session rescheduled': 'تم تغيير موعد جلسة مباشرة',
  '"{0}" of "{1}" moved to {2}.':
    'تم نقل موعد الجلسة «{0}» في دورة «{1}» إلى {2}.',
  'Live session cancelled': 'تم إلغاء جلسة مباشرة',
  '"{0}" of "{1}" on {2} was cancelled.':
    'تم إلغاء الجلسة «{0}» في دورة «{1}» التي كانت يوم {2}.',
  'Live session recording available': 'تسجيل الجلسة المباشرة متاح',
  'The recording of "{0}" of "{1}" is available.':
    'تسجيل الجلسة «{0}» في دورة «{1}» متاح الآن.',
  'Live session starting soon': 'جلسة مباشرة تبدأ قريبًا',
  '"{0}" of "{1}" starts at {2}.': 'تبدأ الجلسة «{0}» في دورة «{1}» في {2}.',

  // ---------------------------------------------------------- assignments
  'Assignment "{0}" has no instructions': 'التكليف «{0}» بلا تعليمات',
  'This lesson is not an assignment': 'هذا الدرس ليس تكليفًا',
  'Enroll in the course to hand in this assignment':
    'سجّل في الدورة لتسلّم هذا التكليف',
  'Your subscription has ended: renew it to hand in this assignment':
    'انتهى اشتراكك: جدّده لتسلّم هذا التكليف',
  'Add your work: a text, a link or a file (field name: "file")':
    'أضف عملك: نصًا أو رابطًا أو ملفًا (اسم الحقل: "file")',
  'This assignment is already approved': 'تم اعتماد هذا التكليف بالفعل',
  'Your previous version is waiting for review: withdraw it to hand in a new one':
    'نسختك السابقة بانتظار المراجعة: اسحبها لتسلّم نسخة جديدة',
  'Submission not found': 'التسليم غير موجود',
  'Only a submission waiting for review can be withdrawn':
    'لا يمكن سحب إلا التسليم الذي ينتظر المراجعة',
  'Submission withdrawn': 'تم سحب التسليم',
  'Only the course instructor can review its assignments':
    'مدرّس الدورة فقط يمكنه مراجعة تكليفاتها',
  'Tell the student what to change (feedback)':
    'اكتب للطالب ما يجب تعديله (feedback)',
  'This submission was already reviewed': 'تمت مراجعة هذا التسليم بالفعل',
  'This assignment is completed once the instructor approves your work':
    'يكتمل هذا التكليف عندما يعتمد المدرّس عملك',
  'New assignment submission': 'تسليم تكليف جديد',
  'A student handed in "{0}" of "{1}".':
    'سلّم أحد الطلاب التكليف «{0}» في دورة «{1}».',
  'Assignment approved': 'تم اعتماد التكليف',
  'Your work for "{0}" was approved.': 'تم اعتماد عملك في «{0}».',
  'Assignment needs changes': 'التكليف يحتاج إلى تعديلات',
  'Your work for "{0}" needs changes: read the feedback and hand in a new version.':
    'عملك في «{0}» يحتاج إلى تعديلات: اقرأ الملاحظات وسلّم نسخة جديدة.',

  // ----------------------------------------------------------- affiliates
  'This code is taken': 'هذا الكود مستخدم بالفعل',
  'code must be 4-20 letters or digits':
    'يجب أن يتكون code من 4 إلى 20 حرفًا أو رقمًا',
  'Invalid referral code': 'كود الإحالة غير صالح',
  'Unknown referral code': 'كود الإحالة غير معروف',
  'You are not an affiliate yet: join the program first':
    'أنت لست مسوّقًا بالعمولة بعد: انضم إلى البرنامج أولًا',
  'Affiliate not found': 'المسوّق غير موجود',
  'You earned a referral commission': 'ربحت عمولة إحالة',
  'A purchase through your link earned you {0} {1}.':
    'عملية شراء عبر رابطك أكسبتك {0} {1}.',
  'Affiliate account suspended': 'تم إيقاف حساب التسويق بالعمولة',
  'Your referral links no longer earn commissions. Contact support for details.':
    'روابط الإحالة الخاصة بك لم تعد تكسب عمولات. تواصل مع الدعم لمعرفة التفاصيل.',

  // ------------------------------------------------------------ analytics
  'Only the course instructor can see its analytics':
    'مدرّس الدورة فقط يمكنه رؤية إحصاءاتها',

  // ------------------------------------------------------- review fixes
  "You can't reset your own two-factor authentication: ask another admin":
    'لا يمكنك إعادة ضبط التحقق بخطوتين الخاص بك: اطلب ذلك من مسؤول آخر',

  '"{0}" costs less as separate courses right now':
    'دورات «{0}» أرخص حاليًا عند شرائها منفصلة',
  'This affiliate is suspended: reactivate them or reject the payout':
    'هذا المسوّق موقوف: أعد تفعيله أو ارفض طلب السحب',

  'Set a password first (POST /auth/forgot-password), then turn on two-factor authentication':
    'عيّن كلمة مرور أولًا (POST /auth/forgot-password)، ثم فعّل التحقق بخطوتين',
  'This request already succeeded, but its response is no longer available':
    'نجح هذا الطلب بالفعل، لكن استجابته لم تعد متاحة',

  // -------------------------------------------------------------- phase 9
  'An image is required (field name: "image")':
    'الصورة مطلوبة (اسم الحقل: "image")',

  'Device removed': 'تمت إزالة الجهاز',

  'A receipt is available once the order is paid':
    'يتوفر الإيصال بعد دفع الطلب',
  'This order does not need attention': 'هذا الطلب لا يحتاج إلى مراجعة',
  'Logged out of every device': 'تم تسجيل الخروج من كل الأجهزة',
  'Session not found': 'الجلسة غير موجودة',
  'Signed out of this device': 'تم تسجيل الخروج من هذا الجهاز',
  'You can only manage your own courses': 'يمكنك إدارة دوراتك فقط',
  'You can only edit your own answers': 'يمكنك تعديل إجاباتك فقط',
  '"to" must be after "from", at most 62 days later':
    'يجب أن يكون "to" بعد "from" بـ 62 يومًا على الأكثر',
  'Your courses have other currencies: use a percentage coupon or pick a course':
    'دوراتك بعملات مختلفة: استخدم كوبون نسبة مئوية أو اختر دورة واحدة',
  'compareAtPrice must be higher than the price':
    'يجب أن يكون السعر قبل الخصم (compareAtPrice) أعلى من السعر',

  // -------------------------------------------------------------- phase 10
  'Enroll in this course to take notes': 'اشترك في هذه الدورة لتدوين الملاحظات',
  'You can keep up to {0} notes on a lesson':
    'يمكنك الاحتفاظ بـ {0} ملاحظة كحد أقصى على الدرس الواحد',
  'Note not found': 'الملاحظة غير موجودة',
  'Note deleted': 'تم حذف الملاحظة',
  'Enroll in this course to read its announcements':
    'اشترك في هذه الدورة لقراءة إعلاناتها',
  'Only the course instructor can post announcements':
    'مدرّس الدورة فقط يمكنه نشر الإعلانات',
  'Announcements are for courses students can take (published or archived)':
    'الإعلانات للدورات المتاحة للطلاب (المنشورة أو المؤرشفة)',
  'A course can send up to {0} announcements a day':
    'يمكن للدورة إرسال {0} إعلانات كحد أقصى في اليوم',
  'Announcement deleted': 'تم حذف الإعلان',
  'Announcement not found': 'الإعلان غير موجود',
  'New announcement': 'إعلان جديد',
  '"{0}" was posted in "{1}".': 'نُشر "{0}" في "{1}".',

  // -------------------------------------------------------------- phase 11
  'This is already your email': 'هذا هو بريدك الإلكتروني بالفعل',
  'Set a password first (POST /auth/forgot-password), then change your email':
    'عيّن كلمة مرور أولًا (POST /auth/forgot-password)، ثم غيّر بريدك الإلكتروني',
  'We sent a code to your new email. Enter it to confirm the change.':
    'أرسلنا رمزًا إلى بريدك الإلكتروني الجديد. أدخله لتأكيد التغيير.',
  'Email change cancelled': 'تم إلغاء تغيير البريد الإلكتروني',
  'Your email was changed': 'تم تغيير بريدك الإلكتروني',
  'Change your own email from your account (POST /auth/change-email)':
    'غيّر بريدك الإلكتروني من حسابك (POST /auth/change-email)',
  'This is already their email': 'هذا هو بريده الإلكتروني بالفعل',
  'Set your first password with POST /auth/forgot-password: the emailed code proves the account is yours':
    'عيّن أول كلمة مرور عبر POST /auth/forgot-password: الرمز المرسل بالبريد يثبت أن الحساب لك',
  'Admins change their own email from their account':
    'يغيّر المسؤولون بريدهم الإلكتروني من حساباتهم فقط',
  'Refund requests are not available': 'طلبات الاسترداد غير متاحة',
  'Free orders have nothing to refund':
    'الطلبات المجانية ليس لها مبلغ لاسترداده',
  'A refund of this order is already in progress':
    'استرداد مبلغ هذا الطلب قيد التنفيذ بالفعل',
  'You already asked for a refund of this order':
    'لقد طلبت استرداد مبلغ هذا الطلب بالفعل',
  'Your refund request for this order was declined: contact support if you need help':
    'تم رفض طلب الاسترداد لهذا الطلب: تواصل مع الدعم إذا احتجت إلى مساعدة',
  'You completed a course of this order and got its certificate: it cannot be refunded':
    'أكملت دورة من هذا الطلب وحصلت على شهادتها: لا يمكن استرداد مبلغه',
  'Refunds can be asked for within {0} days of the purchase':
    'يمكن طلب الاسترداد خلال {0} يومًا من الشراء',
  'Refund request not found': 'طلب الاسترداد غير موجود',
  'Only a refund request waiting for review can be cancelled':
    'يمكن إلغاء طلب الاسترداد فقط وهو في انتظار المراجعة',
  'This refund request was already decided':
    'تم البت في طلب الاسترداد هذا بالفعل',
  'Requested by the buyer': 'بناءً على طلب المشتري',
  'Refund requested': 'طلب استرداد',
  'A buyer asked for a refund of order {0}.':
    'طلب أحد المشترين استرداد مبلغ الطلب {0}.',
  'Refund approved': 'تمت الموافقة على الاسترداد',
  'Refund request declined': 'تم رفض طلب الاسترداد',
  'Your refund request for order {0} was approved.':
    'تمت الموافقة على طلبك لاسترداد مبلغ الطلب {0}.',
  'Your refund request for order {0} was declined: {1}':
    'تم رفض طلبك لاسترداد مبلغ الطلب {0}: {1}',
  'Send a courseId or a bundleId': 'أرسل courseId أو bundleId',
  'Your cart can hold up to {0} courses':
    'يمكن أن تحتوي سلتك على {0} دورة كحد أقصى',
  'Your cart can hold up to {0} bundles':
    'يمكن أن تحتوي سلتك على {0} باقات كحد أقصى',
  'Only the course instructor can reply to reviews':
    'مدرّس الدورة فقط يمكنه الرد على التقييمات',
  'Your review got a reply': 'تم الرد على تقييمك',
  'The instructor of "{0}" replied to your review.':
    'ردّ مدرّس "{0}" على تقييمك.',
  'The promo video must be a free-preview video lesson of this course':
    'يجب أن يكون الفيديو التعريفي درس فيديو من هذه الدورة متاحًا للمعاينة المجانية',
  'Course {0} is not published: only published courses can be featured':
    'الدورة {0} غير منشورة: يمكن تمييز الدورات المنشورة فقط',
  'Banner not found': 'البانر غير موجود',
  'Banner deleted': 'تم حذف البانر',
  'A link of type "url" needs an https address in linkTarget':
    'الرابط من نوع "url" يحتاج إلى عنوان https في linkTarget',
  'A {0} link needs its id in linkTarget':
    'الرابط من نوع {0} يحتاج إلى المعرّف في linkTarget',
  "The linked {0} was not found (or isn't published)":
    'العنصر المرتبط ({0}) غير موجود أو غير منشور',
  'endsAt must be after startsAt': 'يجب أن يكون endsAt بعد startsAt',
  'Gifts are for single courses: remove the bundles':
    'الهدايا للدورات المفردة فقط: احذف الباقات',
  'This is your own email: buy the courses for yourself instead':
    'هذا بريدك الإلكتروني: اشترِ الدورات لنفسك بدلًا من ذلك',
  'Gift not found': 'الهدية غير موجودة',
  'Only a gift waiting to be redeemed can be sent again':
    'يمكن إعادة إرسال الهدية فقط قبل استلامها',
  'This gift was already redeemed': 'تم استلام هذه الهدية بالفعل',
  'This gift is no longer valid': 'هذه الهدية لم تعد صالحة',
  'You already have every course of this gift':
    'لديك بالفعل كل دورات هذه الهدية',
  'Gift redeemed': 'تم استلام الهدية',
  'Invalid gift code': 'رمز الهدية غير صحيح',
  'This gift was already redeemed: contact support if you need a refund':
    'تم استلام هذه الهدية بالفعل: تواصل مع الدعم إذا احتجت إلى استرداد المبلغ',
  'Gift sent': 'تم إرسال الهدية',
  'Thank you! Your gift of {0} was emailed.':
    'شكرًا لك! أُرسلت هديتك ({0}) بالبريد الإلكتروني.',
  'Your gift was redeemed': 'تم استلام هديتك',
  '{0} can now learn {1}.': 'يمكن لـ {0} الآن تعلّم {1}.',
  'This gift was sent too many times: contact support':
    'تم إرسال هذه الهدية مرات كثيرة: تواصل مع الدعم',
  'You bought this gift: send it to the person it is for':
    'أنت من اشترى هذه الهدية: أرسلها إلى الشخص المقصود',
  "This gift can't be redeemed right now: try again later":
    'لا يمكن استلام هذه الهدية الآن: حاول لاحقًا',
  'This gift was already redeemed: refund the order itself if you still want to':
    'تم استلام هذه الهدية بالفعل: استرد مبلغ الطلب نفسه إذا كنت ما زلت تريد ذلك',

  // Used by later features (kept here so every message has one home)
  '{0} subscription': (interval) =>
    `اشتراك ${word(SUBSCRIPTION_INTERVAL, interval)}`,
};

/**
 * Default messages of class-validator (and the ValidationPipe), matched by
 * shape. Field names stay as they are: they are part of the API.
 */
export const AR_PATTERNS: [RegExp, (...groups: string[]) => string][] = [
  [/^property (\S+) should not exist$/, (p) => `الحقل ${p} غير مسموح به`],
  [
    /^each value in (\S+) (.+)$/,
    (p, rest) => `كل قيمة في ${p}: ${validationRule(rest)}`,
  ],
  [/^All (\S+)'s elements must be unique$/, (p) => `يجب ألا تتكرر عناصر ${p}`],
  [
    /^nested property (\S+) must be either object or array$/,
    (p) => `الحقل ${p} يجب أن يكون كائنًا أو مصفوفة`,
  ],
  [
    /^(\S+) (must .+|should not be empty)$/,
    (p, rule) => `${p}: ${validationRule(rule)}`,
  ],
  [/in JSON at position \d+/, () => 'صيغة JSON غير صحيحة'],
  [/is not valid JSON$/, () => 'صيغة JSON غير صحيحة'],
];

function validationRule(rule: string): string {
  const rules: [RegExp, (...g: string[]) => string][] = [
    [/^must be a string$/, () => 'يجب أن يكون نصًا'],
    [/^should not be empty$/, () => 'يجب ألا يكون فارغًا'],
    [/^must be an email$/, () => 'يجب أن يكون بريدًا إلكترونيًا صحيحًا'],
    [/^must be a UUID$/, () => 'يجب أن يكون معرّفًا صالحًا (UUID)'],
    [/^must be an integer number$/, () => 'يجب أن يكون عددًا صحيحًا'],
    [
      /^must be a number conforming to the specified constraints$/,
      () => 'يجب أن يكون رقمًا صالحًا',
    ],
    [/^must be a boolean value$/, () => 'يجب أن يكون true أو false'],
    [/^must be an array$/, () => 'يجب أن يكون مصفوفة'],
    [/^must be a Date instance$/, () => 'يجب أن يكون تاريخًا صالحًا'],
    [
      /^must be a valid ISO 8601 date string$/,
      () => 'يجب أن يكون تاريخًا صالحًا (ISO 8601)',
    ],
    [/^must be a URL address$/, () => 'يجب أن يكون رابطًا صالحًا'],
    [
      /^must be a valid IANA time-zone$/,
      () => 'يجب أن يكون منطقة زمنية صالحة (مثل Africa/Cairo)',
    ],
    [/^must be a hexadecimal number$/, () => 'يجب أن يكون رقمًا ست عشريًا'],
    [
      /^must be a valid ISO4217 currency code$/,
      () => 'يجب أن يكون رمز عملة صالحًا (ISO 4217)',
    ],
    [/^must be a positive number$/, () => 'يجب أن يكون رقمًا موجبًا'],
    [/^must be an object$/, () => 'يجب أن يكون كائنًا'],
    [/^must not be less than (\S+)$/, (n) => `يجب ألا يقل عن ${n}`],
    [/^must not be greater than (\S+)$/, (n) => `يجب ألا يزيد عن ${n}`],
    [
      /^must be longer than or equal to (\d+) characters?$/,
      (n) => `يجب ألا يقل عن ${n} حرف`,
    ],
    [
      /^must be shorter than or equal to (\d+) characters?$/,
      (n) => `يجب ألا يزيد عن ${n} حرف`,
    ],
    [
      /^must contain at least (\d+) elements?$/,
      (n) => `يجب أن يحتوي على ${n} عنصر على الأقل`,
    ],
    [
      /^must contain no more than (\d+) elements?$/,
      (n) => `يجب ألا يحتوي على أكثر من ${n} عنصر`,
    ],
    [
      /^must be one of the following values: (.*)$/,
      (v) => `يجب أن يكون إحدى القيم: ${v}`,
    ],
    [/^must match (.+) regular expression$/, () => 'صيغته غير صحيحة'],
  ];
  for (const [regex, replace] of rules) {
    const match = regex.exec(rule);
    if (match) return replace(...match.slice(1));
  }
  return rule;
}

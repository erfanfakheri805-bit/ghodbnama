# Store listing / متن معرفی

## نام
فارسی: همسو — قطب‌نمای دوستان   |   English: Hamsu — Friends Compass

## توضیح کوتاه (۸۰ حرف)
fa: قطب‌نمایی که به گوشی دوستانت اشاره می‌کند؛ هرجا که باشند.
en: A compass that points to your friends' phones — wherever they are.

## توضیح کامل (فارسی)
«همسو» یک قطب‌نمای دوطرفه است: سوزنش به‌جای شمال، به گوشی دوستت، خانواده‌ات یا گوشی دومت اشاره می‌کند و فاصله را به متر و کیلومتر نشان می‌دهد — حتی اگر کیلومترها دور باشد.

• با یک کد کوتاه وصل شو؛ بدون حساب کاربری و شماره‌ی تلفن
• چند حلقه (خانواده، دوستان، سفر…) و چند نفر هم‌زمان
• موقعیت‌ها سرتاسری رمزنگاری می‌شوند
• پیداکردن گوشی گم‌شده: آخرین موقعیت حتی بعد از خاموش‌شدن، هشدار وقتی دوباره آنلاین شد، زنگ از راه دور با صدای بلند، ردیابی زنده
• رادار مسیر حرکت، جهت و سرعت
• هشدار نزدیک‌شدن، دورشدن، رسیدن به مکان و خروج از آن
• SOS با یک لمس و تایمر ایمنی (اگر اعلام سلامتی نکنی، SOS خودکار می‌رود)
• قبله‌نما، ذخیره‌ی مکان ماشین/چادر/هتل، نقطه‌ی قرار مشترک
• ظاهر مدرن، تم تیره/روشن، رنگ‌ها و سه سبک قطب‌نما
• فارسی، انگلیسی، عربی و ترکی

## Full description (English)
Hamsu is a two-way compass: instead of north, the needle points to your friend's phone, your family or your second phone — with the exact distance, even kilometres away.
Connect with a short code (no account, no phone number), use several circles, end-to-end encrypted locations, last-known location of a lost phone (even after it turned off), back-online alerts, remote ring, live tracking, radar trail, nearby/too-far/arrival alerts, one-tap SOS, safety timer, Qibla, saved places and shared meeting points. Persian, English, Arabic and Turkish.

## Permission explanations / توضیح مجوزها
- Location (ACCESS_FINE/COARSE_LOCATION): needed to compute the direction and distance to your friends and to share your position with the circles you choose.
- Background location (ACCESS_BACKGROUND_LOCATION): optional; lets sharing and anti-theft protection resume automatically after the phone restarts, only while the user has turned sharing on.
- Foreground service (location): shows a persistent notification while location is shared in the background.
- Notifications: alerts (nearby, offline/back online, SOS, ringing).
- Boot completed: restarts sharing after reboot when the user enabled it.
- Internet: encrypted relay between phones.
- Vibrate / Wake lock: haptic feedback and keeping sharing alive while the screen is off.
- SMS (SEND_SMS / RECEIVE_SMS): optional "offline backup" — when a protected phone has no internet it sends an encrypted location text to the numbers the user typed; the other phone reads only these texts (prefix HM1:) to update the compass. No other SMS content is read or stored.
  (Google Play restricts SMS permissions. To publish on Google Play remove the two <uses-permission> lines for SMS and the SmsReceiver from AndroidManifest.xml.)
- Background location (ACCESS_BACKGROUND_LOCATION) is optional and only used while sharing is on.

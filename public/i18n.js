// الترجمة: الواجهة مكتوبة بالعربي، والطبقة دي بتحوّلها للإنجليزي وقت العرض.
// بتترجم كل نص في الصفحة (وكمان title و placeholder) والرسائل (confirm / prompt)،
// وأي نص فيه ${...} بيتحول لنمط بيقبل أي قيمة مكانه.
// لإضافة نص جديد: أضفه هنا بنفس الكتابة العربية اللي في الكود بالظبط.

const EN = {
  // ---------- الشريط العلوي والصفحة ----------
  'ArabMatrix — تحكم إضاءة LED': 'ArabMatrix — LED lighting control',
  'غير متصل': 'Offline',
  'متصل': 'Online',
  'الإرسال: متوقف': 'Output: off',
  'الإرسال: يعمل': 'Output: on',
  '🎤 الصوت': '🎤 Audio',
  'تجميد': 'Freeze',
  'إطفاء كامل': 'Blackout',
  'الماستر': 'Master',
  'تلقائي': 'Auto',
  'تعديل': 'Edit',
  'نسخ إلى B': 'Copy to B',
  'نسخ إلى A': 'Copy to A',
  'الخرج الرئيسي': 'Main output',
  'زمن الانتقال': 'Fade time',
  'ث': 's',
  'انتقال تلقائي ⇄': 'Auto fade ⇄',
  'قطع فوري': 'Cut',
  'شكل الانتقال': 'Transition',
  'النعومة': 'Softness',
  'عرض الحافة بين A و B': 'Edge width between A and B',
  'الطبقات والمؤثرات': 'Layers & effects',
  'بنك المشاهد': 'Scene bank',
  'قائمة التشغيل': 'Cue list',
  'التايم لاين': 'Timeline',
  'الباتش': 'Patch',
  'الإعدادات': 'Settings',
  'تشغيل/إيقاف الإرسال للشبكة': 'Turn network output on/off',
  'تحليل الصوت من الميكروفون': 'Analyze sound from the microphone',
  'اضغط مع الإيقاع (أو حرف T)': 'Tap along with the beat (or press T)',
  'كشف الإيقاع تلقائيًا من الصوت': 'Detect the beat from audio automatically',
  '${1} × ${2} بكسل': '${1} × ${2} px',
  'FPS ${1} · ${2} بكسل · ${3} يونيفرس · ${4} قناة · ${5} حزمة مُرسلة': 'FPS ${1} · ${2} px · ${3} universes · ${4} channels · ${5} packets sent',
  'English': 'العربية',

  // ---------- الطبقات ----------
  'تعديل:': 'Edit:',
  '+ إضافة طبقة': '+ Add layer',
  'لا توجد طبقات. أضف مؤثرًا من القائمة بالأعلى.': 'No layers. Add an effect from the list above.',
  'طبقة ${1}': 'Layer ${1}',
  'تشغيل': 'On',
  'الدمج': 'Blend',
  'الشفافية': 'Opacity',
  'شفافية الطبقة تنبض مع الإيقاع': 'Layer opacity pulses with the beat',
  'سرعة المؤثر تتبع الـ BPM (عند 120 BPM = السرعة العادية)': 'Effect speed follows the BPM (120 BPM = normal speed)',
  'السرعة مع BPM': 'Speed follows BPM',
  'لأعلى': 'Up',
  'لأسفل': 'Down',
  'حذف': 'Delete',
  'الطبقة الأعلى تُرسم فوق التي تحتها. استخدم "جمع" أو "الأفتح" لدمج مؤثرات خلفيتها سوداء (نص، نجوم، حلقات).':
    'Upper layers draw over lower ones. Use "Add" or "Lighten" for effects with a black background (text, stars, rings).',
  '"قناع": الطبقة نفسها مش بتظهر، لكن مكان النور فيها بيحدد فين الطبقات اللي تحتها تظهر (مثلاً نص فوق قوس قزح = نص ملوّن). "قناع معكوس" العكس.':
    '"Mask": the layer itself is not shown; its lit areas decide where the layers below show through (e.g. text over a rainbow = colored text). "Inverted mask" does the opposite.',
  'تم تطبيق "${1}"': 'Applied "${1}"',
  'اختار إعداد (${1})': 'Choose a preset (${1})',
  'مفيش إعدادات محفوظة': 'No saved presets',
  'الإعدادات المحفوظة:': 'Presets:',
  'اسم الإعداد:': 'Preset name:',
  'تم الحفظ': 'Saved',
  '💾 حفظ الحالي': '💾 Save current',
  'اختار الإعداد اللي عايز تحذفه الأول': 'Choose the preset to delete first',
  'حذف "${1}"؟': 'Delete "${1}"?',
  'محمّلة (${1}×${2})': 'Loaded (${1}×${2})',
  'لا توجد صورة': 'No image',
  'يعمل: ${1}': 'Running: ${1}',
  'لا يوجد مصدر': 'No source',
  '🎞 ملف فيديو': '🎞 Video file',
  'تعذّر تشغيل الفيديو: ${1}': 'Could not play the video: ${1}',
  'تعذّر فتح الكاميرا': 'Could not open the camera',
  '📷 الكاميرا': '📷 Camera',
  'تم إلغاء التقاط الشاشة': 'Screen capture cancelled',
  '🖥 الشاشة': '🖥 Screen',
  'إيقاف': 'Stop',
  'المصدر مشترك بين كل طبقات الفيديو، ويُشغَّل من هذه النافذة (لازم تفضل مفتوحة).': 'The source is shared by all video layers and runs from this window (keep it open).',
  'تطبيق الكود (Ctrl+Enter)': 'Apply code (Ctrl+Enter)',
  'تعديل الكود متاح فقط من الجهاز اللي شغال عليه البرنامج.': 'Code can only be edited on the computer running the engine.',
  'تعديل السكريبت مسموح فقط من نفس الجهاز اللي شغال عليه البرنامج.': 'Scripts can only be edited on the computer running the engine.',
  'الكود أخذ وقتًا طويلاً (حلقة لا تنتهي؟)': 'The code took too long (endless loop?)',

  // ---------- بنك المشاهد وقائمة التشغيل ----------
  'فارغ': 'empty',
  '(فارغ)': '(empty)',
  'تحميل في الـ Deck غير الظاهر والانتقال إليه': 'Load into the hidden deck and fade to it',
  'استبدال "${1}" بمحتوى Deck ${2}؟': 'Replace "${1}" with the contents of Deck ${2}?',
  'حفظ ${1}': 'Save ${1}',
  'اسم المشهد': 'Scene name',
  'حذف المشهد؟': 'Delete this scene?',
  'زر "حفظ ${1}" يخزن كل طبقات Deck ${2} الحالية في الخانة. "← A" و"← B" يحمّلان المشهد في الـ Deck. حمّل المشهد في الـ Deck غير الظاهر ثم استخدم الانتقال التلقائي.':
    '"Save ${1}" stores all current layers of Deck ${2} in the slot. "← A" and "← B" load the scene into that deck. Load a scene into the hidden deck, then use Auto fade.',
  'إيقاف ■': 'Stop ■',
  'يعمل — المشهد رقم ${1}': 'Running — step ${1}',
  'متوقف': 'Stopped',
  'الوحدة': 'Unit',
  'ثواني': 'Seconds',
  'ضربات (مع الإيقاع)': 'Beats (follow tempo)',
  '+ إضافة خطوة': '+ Add step',
  'كل خطوة تحمّل مشهدًا من البنك إلى الـ Deck غير الظاهر، ثم تنتقل إليه خلال "زمن الانتقال"، وتبقى عليه مدة "الثبات" ثم تنتقل للخطوة التالية. القائمة تتكرر تلقائيًا.':
    'Each step loads a scene from the bank into the hidden deck, fades to it over the "Fade" time, holds for the "Hold" time, then moves on. The list loops.',
  'المشهد': 'Scene',
  'الانتقال (ضربات)': 'Fade (beats)',
  'الثبات (ضربات)': 'Hold (beats)',
  'الانتقال (ث)': 'Fade (s)',
  'الثبات (ث)': 'Hold (s)',
  'القائمة فارغة. احفظ مشاهد في البنك أولاً ثم أضف خطوات.': 'The list is empty. Save scenes in the bank first, then add steps.',

  // ---------- الإعدادات ----------
  'المصفوفة': 'Matrix',
  'العرض × الارتفاع': 'Width × height',
  'تطبيق': 'Apply',
  'بعد تغيير الحجم استخدم "باتش تلقائي" من تبويب الباتش، أو عدّل الأجزاء يدويًا.': 'After resizing, use "Auto patch" in the Patch tab or edit the segments by hand.',
  'معدل الإطارات (FPS)': 'Frame rate (FPS)',
  'الخرج': 'Output',
  'جاما (Gamma)': 'Gamma',
  'أولوية sACN': 'sACN priority',
  'جاما 2.2 تقريبًا تعطي ألوانًا أدق على أغلب شرائط LED. الإرسال يبدأ من زر "الإرسال" في الأعلى.': 'A gamma of about 2.2 gives truer colors on most LED strips. Start sending with the "Output" button at the top.',
  'ملف العرض': 'Show file',
  'تصدير العرض': 'Export show',
  'استيراد عرض': 'Import show',
  'عرض جديد فارغ؟ سيُحذف العرض الحالي.': 'Start a new empty show? The current show will be deleted.',
  'عرض جديد': 'New show',
  'العرض يُحفظ تلقائيًا على الجهاز اللي شغال عليه المحرّك.': 'The show is saved automatically on the computer running the engine.',
  'التحكم من كونسول إضاءة (Art-Net In)': 'Lighting console control (Art-Net In)',
  'تفعيل': 'Enable',
  'أول قناة': 'First channel',
  'الحالة': 'Status',
  'يستمع · ${1} حزمة مستقبلة': 'Listening · ${1} packets received',
  'القنوات بالترتيب من "أول قناة": ${1}': 'Channels in order from "First channel": ${1}',
  'الكروس فيدر': 'Crossfader',
  'تشغيل مشهد (1..255)': 'Play scene (1..255)',
  'إطفاء كامل (فوق 50%)': 'Blackout (above 50%)',
  'زمن الانتقال (0..10 ث)': 'Fade time (0..10 s)',
  'ملف غير صالح': 'Invalid file',
  'تعذّر حفظ العرض:': 'Could not save the show:',

  // ---------- MIDI ----------
  'حرّك أي زر...': 'Move any control...',
  'تعلّم': 'Learn',
  'التحكم بـ MIDI': 'MIDI control',
  'الأجهزة: ${1}': 'Devices: ${1}',
  'لا يوجد جهاز MIDI متصل': 'No MIDI device connected',
  'تفعيل MIDI': 'Enable MIDI',
  'آخر إشارة: ${1}': 'Last message: ${1}',
  '+ إضافة تحكم': '+ Add control',
  'اضغط "تعلّم" ثم حرّك الفيدر أو اضغط الزر في جهاز الـ MIDI ليتم ربطه. التحكم بالـ MIDI يعمل طالما هذه النافذة مفتوحة.':
    'Press "Learn", then move a fader or press a button on the MIDI device to map it. MIDI control works while this window is open.',
  'الوظيفة': 'Function',
  'التحكم': 'Control',
  'لا يوجد ربط بعد.': 'No mappings yet.',
  'الماستر (فيدر)': 'Master (fader)',
  'الكروس فيدر (فيدر)': 'Crossfader (fader)',
  'إطفاء كامل (زر)': 'Blackout (button)',
  'تجميد (زر)': 'Freeze (button)',
  'انتقال تلقائي (زر)': 'Auto fade (button)',
  'GO قائمة التشغيل (زر)': 'Cue list GO (button)',
  'إيقاف القائمة (زر)': 'Cue list stop (button)',
  'تشغيل مشهد ${1} (زر)': 'Play scene ${1} (button)',
  'CC ${1} · قناة ${2}': 'CC ${1} · channel ${2}',
  'نوتة ${1} · قناة ${2}': 'Note ${1} · channel ${2}',
  'المتصفح لا يدعم MIDI (استخدم Chrome أو Edge أو نسخة سطح المكتب).': 'This browser has no MIDI support (use Chrome, Edge or the desktop app).',
  'تم رفض إذن MIDI.': 'MIDI permission was denied.',
  'تعذّر فتح الميكروفون. لازم تفتح الواجهة من نفس الجهاز (localhost) أو عبر HTTPS وتسمح باستخدامه.': 'Could not open the microphone. Open the UI on the same computer (localhost) or over HTTPS, and allow access.',
  'كشف تلقائي من الصوت · الثقة ${1}%': 'Auto-detected from audio · confidence ${1}%',
  'يدوي (TAP أو رقم)': 'Manual (TAP or number)',
  'ف': 'f',

  // ---------- الباتش ----------
  'صفوف متعرجة (Snake)': 'Rows, snake',
  'صفوف عادية': 'Rows',
  'أعمدة متعرجة': 'Columns, snake',
  'أعمدة عادية': 'Columns',
  'أعلى يسار': 'Top left',
  'أعلى يمين': 'Top right',
  'أسفل يسار': 'Bottom left',
  'أسفل يمين': 'Bottom right',
  'إيقاف (العرض العادي)': 'Off (normal show)',
  'نقطة متحركة بترتيب التوصيل': 'Dot walking the wiring order',
  'تمييز الأجزاء ونقطة البداية': 'Highlight segments and start pixel',
  'لون مختلف لكل Universe': 'A color per universe',
  'أبيض كامل': 'Full white',
  'أحمر': 'Red',
  'أخضر': 'Green',
  'أزرق': 'Blue',
  'استبدال الباتش الحالي بباتش تلقائي يغطي المصفوفة كاملة؟': 'Replace the current patch with an auto patch covering the whole matrix?',
  'الملف لا يحتوي على نقاط بصيغة x,y': 'The file has no points in x,y format',
  'تم استيراد ${1} بكسل': 'Imported ${1} pixels',
  'منفذ جهاز USB-DMX': 'USB-DMX device port',
  'IP الكنترولر': 'Controller IP',
  'DDP مش بيستخدم Universes': 'DDP does not use universes',
  'جهاز USB-DMX أو Open DMX بيطلع Universe واحد': 'A USB-DMX or Open DMX device outputs one universe',
  'Open DMX: للكابلات البسيطة اللي فيها شريحة FTDI من غير معالج؛ البرنامج نفسه بيظبط توقيت DMX (حوالي 40 إطار في الثانية).':
    'Open DMX: for simple FTDI cables without a processor; the app itself times the DMX signal (about 40 frames per second).',
  'رقم أول بكسل على الكنترولر': 'First pixel number on the controller',
  'جزء حر · ${1} بكسل': 'Free-form · ${1} px',
  'إنهاء الرسم': 'Finish drawing',
  '✎ رسم': '✎ Draw',
  'تراجع': 'Undo',
  'استيراد CSV': 'Import CSV',
  'مسح كل نقاط الجزء؟': 'Clear all points of this segment?',
  'مسح': 'Clear',
  'جاري البحث على الشبكة...': 'Searching the network...',
  'لم يتم العثور على أي كنترولر. تأكد أن الكنترولر شغال وعلى نفس الشبكة، وأن جدار الحماية يسمح للبرنامج.': 'No controllers found. Check the controller is on and on the same network, and that the firewall allows the app.',
  'الاسم': 'Name',
  'تطبيق على جزء': 'Apply to segment',
  'تم ضبط الجزء على ${1}': 'Segment set to ${1}',
  'أضف جزءًا أولاً': 'Add a segment first',
  'DDP: اكتب IP كنترولر WLED، و"القناة" هنا هي رقم أول بكسل (1 = أول بكسل). كل البكسلات بتتبعت لنفس الـ IP من غير Universes.':
    'DDP: enter the WLED controller IP; "Channel" here is the first pixel number (1 = first pixel). All pixels go to that IP without universes.',
  'USB-DMX: اختار منفذ الجهاز (زي COM3) لأي جهاز متوافق مع Enttec DMX USB Pro، والحد 512 قناة لكل جهاز.':
    'USB-DMX: pick the device port (like COM3) for any Enttec DMX USB Pro compatible device; 512 channels per device.',
  'المنافذ المتاحة: ${1}': 'Available ports: ${1}',
  'مفيش منافذ USB متوصلة دلوقتي.': 'No USB ports connected right now.',
  'قناة ${1}': 'Channel ${1}',
  'باتش تلقائي Art-Net': 'Auto patch Art-Net',
  'باتش تلقائي sACN': 'Auto patch sACN',
  '+ جزء مستطيل': '+ Rectangle segment',
  'ارسم البكسلات بالترتيب على الخرج الرئيسي (اضغط واسحب)': 'Draw the pixels in order on the main output (click and drag)',
  '+ جزء حر (رسم)': '+ Free-form segment (draw)',
  'الإجمالي: ${1} بكسل · ${2} يونيفرس · ${3} قناة': 'Total: ${1} px · ${2} universes · ${3} channels',
  'أنماط الاختبار': 'Test patterns',
  'السرعة': 'Speed',
  'بكسل/ث': 'px/s',
  'إيقاف الاختبار': 'Stop test',
  'شغّل "الإرسال" من الأعلى لتشوف الاختبار على الأجهزة.': 'Turn on "Output" at the top to see the test on your fixtures.',
  'النقطة المتحركة تمشي بنفس ترتيب توصيل البكسلات: لو مشيت في مكان غلط على الأجهزة، يبقى التوصيل أو نقطة البداية محتاجين تعديل.':
    'The moving dot follows the pixel wiring order: if it goes the wrong way on your fixtures, fix the wiring or start corner.',
  'اسحب أي جزء على الخرج الرئيسي لتحريكه، واسحب المربع الأبيض في ركنه لتغيير حجمه.': 'Drag a segment on the main output to move it; drag the white square in its corner to resize.',
  'الخط الرفيع يوضح ترتيب التوصيل، والدائرة هي أول بكسل.': 'The thin line shows the wiring order; the circle is the first pixel.',
  '"الجزء الحر" لأي شكل: ارسم البكسلات بالترتيب أو استورد ملف CSV فيه سطر "x,y" لكل بكسل.': 'Use a "free-form segment" for any shape: draw the pixels in order or import a CSV with one "x,y" line per pixel.',
  'البروتوكول': 'Protocol',
  'القناة': 'Channel',
  'العرض': 'Width',
  'الارتفاع': 'Height',
  'التوصيل': 'Wiring',
  'البداية': 'Start',
  'ترتيب الألوان': 'Color order',
  'بكسل/يونيفرس': 'Px/universe',
  'البحث عن الكنترولرات (Art-Net)': 'Find controllers (Art-Net)',
  'جاري البحث...': 'Searching...',
  '🔍 بحث في الشبكة': '🔍 Search network',
  'مراقبة DMX': 'DMX monitor',
  'القيم اللي بتتبعت للقنوات 1–512 (حتى لو الإرسال متوقف). في DDP بيظهر أول 512 بايت.': 'Values sent on channels 1–512 (even while output is off). For DDP, the first 512 bytes are shown.',
  'DDP → ${1} · ${2} بكسل': 'DDP → ${1} · ${2} px',
  'USB-DMX → ${1}': 'USB-DMX → ${1}',
  'Open DMX → ${1}': 'Open DMX → ${1}',
  '(بدون IP)': '(no IP)',
  '(بدون منفذ)': '(no port)',
  'مكتبة المنفذ التسلسلي غير متاحة: ${1}': 'Serial port library unavailable: ${1}',
  'مكتبة المنفذ التسلسلي غير متاحة': 'Serial port library unavailable',
  'تعذر قراءة قائمة المنافذ: ${1} (تقدر تكتب اسم المنفذ يدويًا)': 'Could not list ports: ${1} (you can type the port name)',
  'USB-DMX: "${1}" مش اسم منفذ صحيح (مثال: COM3)': 'USB-DMX: "${1}" is not a valid port name (e.g. COM3)',
  'USB-DMX ${1}: المنفذ اتقفل': 'USB-DMX ${1}: port closed',
  'Open DMX: "${1}" مش اسم منفذ صحيح (مثال: COM3)': 'Open DMX: "${1}" is not a valid port name (e.g. COM3)',
  'Open DMX ${1}: المنفذ اتقفل': 'Open DMX ${1}: port closed',

  // ---------- التايم لاين ----------
  'تعذّر قراءة الملف الصوتي': 'Could not read the audio file',
  'التزامن مع MTC — في انتظار Timecode': 'MTC sync — waiting for timecode',
  'حمّل أغنية لعرض الموجة': 'Load a song to show its waveform',
  'اذهب لهذا الوقت': 'Go to this time',
  'المصدر': 'Source',
  'الأغنية': 'Song',
  'إزاحة (ثانية)': 'Offset (s)',
  'MTC يعمل (${1} إطار/ث)': 'MTC running (${1} fps)',
  'لا يوجد MTC — شغّل برنامج الصوت وفعّل إرسال MTC': 'No MTC — start your audio software and enable MTC output',
  '📂 تحميل أغنية': '📂 Load song',
  'آخر أغنية: ${1} (حمّلها مرة أخرى)': 'Last song: ${1} (load it again)',
  'لا توجد أغنية': 'No song',
  '⏸ إيقاف مؤقت': '⏸ Pause',
  '▶ تشغيل': '▶ Play',
  '⏮ البداية': '⏮ Start',
  '⏺ يسجّل...': '⏺ Recording...',
  '⏺ تسجيل': '⏺ Record',
  'المشاهد:': 'Scenes:',
  'احفظ مشاهد في البنك أولاً.': 'Save scenes in the bank first.',
  'للبرمجة السريعة: شغّل الأغنية، فعّل "تسجيل"، واضغط أزرار المشاهد في اللحظة المناسبة — كل ضغطة تتسجل كحدث.':
    'Quick programming: play the song, turn on "Record" and press scene buttons at the right moments — each press becomes an event.',
  'بعدها تقدر تعدّل الأوقات بالضبط من الجدول. اضغط على الموجة للانتقال لأي مكان في الأغنية.': 'Then fine-tune the times in the table. Click the waveform to jump anywhere in the song.',
  'الأحداث (${1})': 'Events (${1})',
  '+ حدث عند المؤشر': '+ Event at cursor',
  'مسح كل الأحداث؟': 'Clear all events?',
  'مسح الكل': 'Clear all',
  'الوقت (ث)': 'Time (s)',
  'لا توجد أحداث بعد.': 'No events yet.',
  'الكاميرا': 'Camera',
  'الشاشة': 'Screen',

  // ---------- المؤثرات ----------
  'قوس قزح': 'Rainbow', 'محيط': 'Ocean', 'غروب': 'Sunset', 'حمم': 'Lava', 'غابة': 'Forest', 'نيون': 'Neon',
  'ثلج': 'Ice', 'حفلة': 'Party', 'دافي': 'Warm', 'أبيض وأسود': 'Black & white', 'الباليتة': 'Palette',
  'أفقي': 'Horizontal', 'رأسي': 'Vertical', 'قطري': 'Diagonal', 'دائري': 'Radial',
  'لون ثابت': 'Solid color', 'اللون': 'Color', 'التكرار': 'Repeat', 'التشبّع': 'Saturation', 'الاتجاه': 'Direction',
  'بلازما': 'Plasma', 'الحجم': 'Size', 'إزاحة اللون': 'Hue shift', 'مدى الألوان': 'Color range',
  'موجة لونين': 'Two-color wave', 'اللون 1': 'Color 1', 'اللون 2': 'Color 2', 'عدد الموجات': 'Waves', 'الحدّة': 'Sharpness',
  'تدرّج دوّار': 'Rotating gradient', 'الزاوية': 'Angle', 'سرعة الدوران': 'Rotation speed',
  'حلقات نابضة': 'Pulse rings', 'العدد': 'Count', 'السُمك': 'Thickness', 'ألوان متغيرة': 'Cycling colors',
  'نار': 'Fire', 'التبريد': 'Cooling', 'الشرر': 'Sparks', 'بنفسجي': 'Purple', 'الألوان': 'Colors',
  'نجوم متلألئة': 'Twinkling stars', 'الكثافة': 'Density', 'سرعة الانطفاء': 'Fade speed', 'ألوان عشوائية': 'Random colors',
  'مطر رقمي': 'Digital rain', 'طول الذيل': 'Trail length',
  'ستروب': 'Strobe', 'التردد (Hz)': 'Rate (Hz)', 'مدة الوميض': 'Flash length', 'حر (بالتردد)': 'Free (by rate)',
  'مرة كل ضربة': 'Once per beat', 'مرتين كل ضربة': 'Twice per beat', '4 كل ضربة': '4 per beat', 'كل ضربتين': 'Every 2 beats', 'مع الإيقاع': 'Sync',
  'نص متحرك': 'Scrolling text', 'النص': 'Text', 'السرعة (بكسل/ث)': 'Speed (px/s)',
  'صورة': 'Image', 'الصورة': 'Image', 'تحريك أفقي': 'Scroll X', 'تحريك رأسي': 'Scroll Y',
  'إكولايزر (صوت)': 'Equalizer (audio)', 'لون الأسفل': 'Bottom color', 'لون الأعلى': 'Top color', 'الحساسية': 'Sensitivity', 'مرآة من المنتصف': 'Mirror from center',
  'نبض الصوت': 'Sound pulse', 'باص': 'Bass', 'متوسط': 'Mid', 'حاد': 'Treble', 'الكل': 'All', 'الترددات': 'Band',
  'تغيير اللون مع الإيقاع': 'Change color with the beat',
  'وميض الإيقاع': 'Beat flash', 'كل ضربة': 'Every beat', 'كل مازورة (4)': 'Every bar (4)', 'تبديل اللونين': 'Alternate colors',
  'أعمدة الإيقاع': 'Beat bars', 'عدد الأعمدة': 'Bars', 'بالترتيب': 'In order', 'ذهاب وعودة': 'Bounce', 'عشوائي': 'Random', 'الترتيب': 'Order',
  'فيديو / كاميرا': 'Video / camera', 'عكس أفقي': 'Mirror', 'الإضاءة': 'Brightness',
  'سكريبت (برمجة)': 'Script (code)', 'الكود': 'Code',
  'بدون': 'None', 'نبض كل ضربة': 'Pulse every beat', 'نبض كل ضربتين': 'Pulse every 2 beats', 'نبض كل مازورة': 'Pulse every bar', 'ضربة وضربة': 'Every other beat',
  'عادي': 'Normal', 'جمع': 'Add', 'الأفتح': 'Lighten', 'ضرب': 'Multiply', 'طرح': 'Subtract', 'قناع': 'Mask', 'قناع معكوس': 'Inverted mask',
  'ذوبان (Crossfade)': 'Crossfade', 'مسح لليمين': 'Wipe right', 'مسح لليسار': 'Wipe left', 'مسح لتحت': 'Wipe down', 'مسح لفوق': 'Wipe up',
  'دايرة من النص': 'Iris out', 'دايرة للنص': 'Iris in', 'معيّن': 'Diamond', 'عقارب الساعة': 'Clock', 'شرائح': 'Blinds', 'نقط عشوائية': 'Dissolve',

  // ---------- أسماء افتراضية ----------
  'خرج ${1}': 'Output ${1}',
  'حر ${1}': 'Free ${1}',
  'مشهد ${1}': 'Scene ${1}',
  'إعداد ${1}': 'Preset ${1}',

  // أنماط عامة (لازم تفضل في الآخر): الجزء اللي بعد الرقم بيتترجم لوحده
  '${1}. ${2}': '${1}. ${2}',
  '${1}) ${2}': '${1}) ${2}',

  // أدوات النصوص واللافتات
  'النص (Enter = سطر جديد)': 'Text (Enter = new line)', 'الخط': 'Font', 'الحركة': 'Animation', 'مدة الوقوف (ث)': 'Hold time (s)',
  'حجم الحروف': 'Letter size', 'المكان': 'Position', 'إطار / ظل': 'Outline / shadow', 'لون الإطار': 'Outline color',
  'خط الجهاز': 'System font', 'Reem Kufi (كوفي)': 'Reem Kufi (Kufic)', 'Amiri (نسخ)': 'Amiri (Naskh)',
  'شريط متحرك': 'Scrolling ticker', 'ثابت في النص': 'Static, centered', 'يدخل ويقف ويخرج': 'Enter, stop, exit',
  'يظهر حرف حرف': 'Typewriter', 'يكبر ويصغر': 'Zoom in and out', 'موجة': 'Wave', 'وميض': 'Blink', 'يطلع لفوق': 'Scroll up',
  'الشاشة كلها': 'Whole screen', 'النص اللي فوق': 'Top half', 'النص اللي تحت': 'Bottom half',
  'بدون': 'None', 'إطار حوالين الحروف': 'Outline', 'ظل': 'Shadow',
  'ساعة وتاريخ ومواقيت صلاة': 'Clock, date & prayer times', 'يعرض': 'Shows', 'نظام 12 ساعة': '12-hour clock',
  'الأرقام': 'Digits', 'أرقام عربية ١٢٣': 'Eastern Arabic digits', 'أرقام 123': 'Digits 123', 'اللغة': 'Language', 'عربي': 'Arabic',
  'سرعة الشريط': 'Scroll speed',
  'خط العرض': 'Latitude', 'خط الطول': 'Longitude', 'طريقة الحساب': 'Calculation method', 'حساب العصر': 'Asr calculation',
  'العصر: الجمهور': 'Asr: standard', 'العصر: الحنفي': 'Asr: Hanafi', 'تعديل الهجري (أيام)': 'Hijri adjustment (days)',
  'تبديل المواقيت كل (ث)': 'Switch prayer every (s)',
  'الساعة': 'Time', 'الساعة بالثواني': 'Time with seconds', 'التاريخ الميلادي': 'Gregorian date', 'التاريخ الهجري': 'Hijri date',
  'الصلاة الجاية ومعادها': 'Next prayer and its time', 'العد التنازلي للصلاة': 'Countdown to next prayer',
  'كل مواقيت الصلاة بالتناوب': 'All prayer times in turn',
  'الهيئة المصرية العامة للمساحة': 'Egyptian General Authority of Survey', 'أم القرى (مكة)': 'Umm al-Qura (Makkah)',
  'رابطة العالم الإسلامي': 'Muslim World League', 'جامعة العلوم الإسلامية بكراتشي': 'University of Islamic Sciences, Karachi',
  'أمريكا الشمالية (ISNA)': 'North America (ISNA)', 'دبي': 'Dubai', 'الكويت': 'Kuwait', 'قطر': 'Qatar',
  '📝 قوالب جاهزة…': '📝 Templates…', 'بيستبدل طبقات الـ Deck بقالب جاهز': 'Replaces the deck layers with a ready template',
  'شريط إعلانات': 'Ad ticker', 'تهنئة بنجوم': 'Greeting with stars', 'اسم بألوان قوس قزح': 'Rainbow name',
  'لافتة محل (سطرين)': 'Shop sign (two lines)', 'كتابة حرف حرف': 'Typewriter text', 'ساعة + تاريخ ميلادي': 'Clock + date',
  'ساعة + تاريخ هجري': 'Clock + Hijri date', 'لافتة مسجد (الساعة + الصلاة الجاية)': 'Mosque sign (clock + next prayer)',
  'نص الإعلان:': 'Ad text:', 'نص التهنئة:': 'Greeting text:', 'الاسم:': 'Name:', 'السطر الأول (اسم المحل):': 'First line (shop name):',
  'السطر التاني:': 'Second line:', 'النص:': 'Text:',
  'عروض اليوم: خصم 20% على كل المنتجات': "Today's offer: 20% off everything", 'ألف مبروك': 'Congratulations',
  'أهلاً وسهلاً': 'Welcome', 'اسم المحل': 'Shop name', 'أهلاً بكم': 'Welcome', 'مرحباً بكم': 'Welcome to you',
  'القالب هيستبدل كل طبقات Deck ${1}. تكمل؟': 'The template will replace all layers of Deck ${1}. Continue?',
  'تم تطبيق قالب "${1}"': 'Applied template "${1}"',
  // كلمة السر
  'كلمة السر': 'Password', 'البرنامج محمي بكلمة سر. اكتبها علشان تتحكم من الجهاز ده.': 'This program is password protected. Enter the password to control it from this device.',
  'دخول': 'Log in', 'كلمة السر غلط.': 'Wrong password.', 'محاولات كتير غلط. استنى ${1} ثانية وجرب تاني.': 'Too many wrong attempts. Wait ${1} seconds and try again.',
  '🔒 التحكم من الأجهزة التانية': '🔒 Control from other devices',
  'إعدادات كلمة السر متاحة بس من الجهاز اللي شغال عليه البرنامج.': 'Password settings are only available on the computer running the program.',
  'محمي بكلمة سر': 'Password protected', 'مفتوح: أي حد على نفس الشبكة يقدر يتحكم': 'Open: anyone on the same network can control it',
  'تغيير كلمة السر': 'Change password', 'كلمة السر الجديدة': 'New password', 'اكتبها تاني': 'Repeat it',
  'كلمة السر لازم تكون 4 حروف أو أكتر': 'The password must be at least 4 characters', 'الكلمتين مش زي بعض': "The two entries don't match",
  'تم حفظ كلمة السر. الأجهزة التانية هتحتاج تدخلها.': 'Password saved. Other devices will need to enter it.',
  'إلغاء كلمة السر': 'Remove password', 'إلغاء كلمة السر؟ أي حد على الشبكة هيقدر يتحكم.': 'Remove the password? Anyone on the network will be able to control it.',
  'افتح البرنامج من موبايل أو جهاز تاني على نفس الشبكة: ': 'Open the program from a phone or another device on the same network: ',
  'الجهاز ده نفسه مش بيحتاج كلمة سر. كلمة السر بتتخزن مشفّرة، وتغييرها بيخرّج كل الأجهزة التانية.': "This computer never needs the password. It is stored hashed, and changing it logs out every other device.",

  // التشغيل لوحده
  '⏰ التشغيل لوحده': '⏰ Unattended', 'تشغيل مشهد': 'Play scene', 'تشغيل قائمة التشغيل': 'Start cue list', 'إيقاف قائمة التشغيل': 'Stop cue list',
  'رجوع النور': 'Lights back on', 'بدء الإرسال': 'Start output', 'إيقاف الإرسال': 'Stop output',
  'أحد': 'Sun', 'اثنين': 'Mon', 'ثلاثاء': 'Tue', 'أربعاء': 'Wed', 'خميس': 'Thu', 'جمعة': 'Fri', 'سبت': 'Sat',
  'يكمل اللي كان شغال': 'Continue what was running', 'اللي المفروض شغال حسب الجدول': 'Whatever the schedule says now',
  '(فارغ)': '(empty)', 'أول ما البرنامج يفتح': 'When the program opens', 'يشغّل': 'Play', 'المشهد': 'Scene',
  'يبدأ الإرسال لوحده': 'Start output automatically',
  '"اللي المفروض شغال حسب الجدول": لو الكهربا قطعت ورجعت، البرنامج بيشوف آخر مواعيد في الجدول ويشغّل اللي المفروض يكون شغال دلوقتي.': '"Whatever the schedule says now": after a power cut, the program looks at the latest scheduled events and plays what should be running now.',
  'التشغيل مع ويندوز': 'Start with Windows', 'يفتح لوحده مع ويندوز': 'Open automatically with Windows', 'يفتح مصغّر': 'Open minimized',
  'مع "يبدأ الإرسال لوحده" والجدول، الشاشة بتشتغل لوحدها كل ما الكمبيوتر يفتح من غير ما حد يلمسه. فعّل كمان الدخول التلقائي لويندوز من غير كلمة سر.': 'With "Start output automatically" and the schedule, the screen runs by itself whenever the computer starts. Also enable automatic Windows sign-in without a password.',
  'الاختيار ده موجود في نسخة ويندوز المثبّتة أو المحمولة (ArabMatrix.exe)، مش في المتصفح.': 'This option is available in the installed or portable Windows version (ArabMatrix.exe), not in the browser.',
  'جدول المواعيد': 'Schedule', 'الحدث الجاي: ${1} — ${2}': 'Next event: ${1} — ${2}', 'مفيش مواعيد.': 'No events.',
  '+ إضافة ميعاد': '+ Add event', 'الأيام': 'Days', 'يعمل إيه': 'Action', 'انتقال (ث)': 'Fade (s)', 'تشغيل مشهد: ${1}': 'Play scene: ${1}',
  'مثال: 6 المغرب تشغيل مشهد، 12 بالليل إطفاء كامل، 9 الصبح رجوع النور. الوقت من ساعة الكمبيوتر اللي شغال عليه البرنامج، والجدول بيشتغل حتى لو النافذة مقفولة أو مصغّرة.': 'Example: 6 PM play a scene, midnight blackout, 9 AM lights back on. Times follow the clock of the computer running the program, and the schedule runs even when the window is closed or minimized.',
  '🔒 وضع العرض فقط': '🔒 Display-only mode', 'قفل التعديل': 'Lock editing', 'رقم سري للقفل': 'PIN for the lock', 'اكتبه تاني': 'Repeat it', '🔒 قفل': '🔒 Lock',
  'الرقم السري لازم يكون 4 حروف أو أكتر': 'The PIN must be at least 4 characters', 'الرقمين مش زي بعض': "The two PINs don't match",
  'العرض والجدول بيفضلوا شغالين، بس محدش يقدر يغيّر حاجة (من الجهاز ده ولا من الموبايل) غير لما يكتب الرقم السري. احفظه كويس.': 'The show and schedule keep running, but nobody can change anything (here or from a phone) without the PIN. Keep it safe.',
  '🔒 وضع العرض فقط — التعديل مقفول': '🔒 Display-only mode — editing is locked', 'فتح القفل': 'Unlock', 'الرقم السري لفتح القفل:': 'PIN to unlock:',
  'الرقم السري غلط.': 'Wrong PIN.', 'اتقفل التعديل': 'Editing locked', 'اتفتح القفل': 'Unlocked',
  'البرنامج مقفول (وضع العرض فقط). افتح القفل الأول.': 'The program is locked (display-only mode). Unlock it first.',

  // صفحة الموبايل
  'ArabMatrix — تحكم من الموبايل': 'ArabMatrix — Mobile control', '💡 رجوع النور': '💡 Lights on', '⏻ إطفاء كامل': '⏻ Blackout',
  'الإرسال: شغال': 'Output: on', '❄ تجميد': '❄ Freeze', '🎬 المشاهد': '🎬 Scenes', 'زمن الانتقال:': 'Fade time:', '${1} ث': '${1} s',
  'مفيش مشاهد محفوظة. احفظ مشاهد في "بنك المشاهد" من الواجهة الكاملة.': 'No saved scenes. Save scenes in the "Scene bank" from the full interface.',
  '▶ قائمة التشغيل': '▶ Cue list', '⏭ التالي': '⏭ Next', '▶ تشغيل': '▶ Play', '■ إيقاف': '■ Stop',
  '💬 رسالة سريعة': '💬 Quick message', 'نص ${1}': 'Text ${1}', '✓ اعرض على الشاشة': '✓ Show on screen', 'اتعرضت الرسالة': 'Message shown',
  'المشهد اللي ظاهر دلوقتي مفيهوش نص. اكتب رسالة وهتتضاف فوقه كشريط متحرك.': 'The scene on screen has no text. Write a message and it will be added on top as a scrolling ticker.',
  'اكتب الرسالة هنا': 'Write the message here', 'اكتب الرسالة الأول': 'Write the message first', '+ اعرض فوق المشهد': '+ Show over the scene',
  'الواجهة الكاملة ←': 'Full interface →',
  'صفحة التحكم من الموبايل (افتحها من أي موبايل على نفس الشبكة): ': 'Mobile control page (open it on any phone on the same network): ',
  '📱 جرّب صفحة الموبايل هنا': '📱 Try the mobile page here',

  // إدارة العروض
  'تصدير المشهد ده لوحده في ملف': 'Export this scene to a file', '📥 استيراد مشاهد من ملف': '📥 Import scenes from a file', '${1} خانة فاضية': '${1} empty slots',
  'الملف ده مش ملف عرض أو مشهد': 'This is not a show or scene file', 'مفيش مشاهد في الملف ده': 'This file has no scenes',
  'مفيش خانات فاضية في بنك المشاهد. امسح مشاهد الأول.': 'The scene bank has no empty slots. Delete some scenes first.',
  'اخترت ${1} مشهد وفيه ${2} خانة فاضية بس': 'You chose ${1} scenes but there are only ${2} empty slots', 'اتضاف ${1} مشهد': '${1} scenes added',
  '📥 استيراد مشاهد': '📥 Import scenes', 'اختار المشاهد اللي عايزها (فيه ${1} خانة فاضية). العرض الحالي مش هيتغير.': 'Choose the scenes you want (${1} empty slots). The current show is not changed.',
  ' · ${1} طبقة': ' · ${1} layers', 'استيراد': 'Import', 'إلغاء': 'Cancel',
  '(بدون — من الخرج الرئيسي)': '(none — main output)', '🔲 مناطق منفصلة': '🔲 Separate zones', '+ منطقة': '+ Zone', '+ شريط تحت': '+ Bottom strip', '+ النص اليمين': '+ Right half',
  'شريط تحت': 'Bottom strip', 'النص اليمين': 'Right half', 'الاسم': 'Name', 'المكان (x، y)': 'Position (x, y)', 'الحجم': 'Size',
  'كل منطقة جزء من الشاشة (بالبكسل، المصفوفة ${1}×${2}) بيعرض مشهد من البنك لوحده، فوق الخرج الرئيسي — مثلاً لافتة المحل في الشاشة كلها وشريط عروض تحت بمحتوى تاني. الماستر والإطفاء الكامل بيأثروا على كل المناطق. تقدر تغيّر مشهد أي منطقة من الموبايل أو من جدول المواعيد.': 'Each zone is part of the screen (in pixels, matrix ${1}×${2}) that plays its own scene from the bank on top of the main output — e.g. the shop sign on the whole screen and an offers strip at the bottom with different content. Master and blackout affect all zones. You can change a zone\'s scene from a phone or the schedule.',
  'تغيير مشهد منطقة': 'Change zone scene', 'اختار المنطقة': 'Choose zone', 'منطقة ${1}': 'Zone ${1}', '🔲 المناطق': '🔲 Zones',
  // مكان الطبقة والفلاتر
  'من غير تكرار': 'No repeat', 'تكرار': 'Repeat', 'تكرار بمرآة': 'Mirror repeat',
  'تنعيم (Blur)': 'Blur', 'عكس الألوان': 'Invert', 'مرآة يمين/شمال': 'Mirror left/right', 'مرآة فوق/تحت': 'Mirror top/bottom',
  'كاليدوسكوب': 'Kaleidoscope', 'بكسلات كبيرة': 'Pixelate', 'إزاحة الألوان': 'Hue shift', 'أبيض وأسود': 'Grayscale',
  'تقليل الألوان': 'Posterize', 'حواف بس': 'Edges only',
  'المكان والفلاتر': 'Placement & filters', 'من الشمال': 'From left', 'من فوق': 'From top', 'الارتفاع': 'Height',
  'الدوران': 'Rotation', 'برّه المكان': 'Outside the area', 'قلب يمين/شمال': 'Flip horizontal', 'قلب فوق/تحت': 'Flip vertical',
  'الشاشة كلها (رجوع)': 'Whole screen (reset)', '+ فلتر…': '+ Filter…', 'لفوق': 'Move up',
  'الفلاتر بتتطبق بالترتيب على الطبقة دي بس.': 'Filters apply in order, to this layer only.',
  // مؤثرات جديدة
  'أشكال': 'Shapes', 'الشكل': 'Shape', 'دايرة': 'Circle', 'مربع': 'Square', 'مثلث': 'Triangle', 'نجمة': 'Star', 'قلب': 'Heart', 'معيّن': 'Diamond',
  'النبض': 'Pulse', 'مليان': 'Filled', 'سُمك الحدود': 'Outline width',
  'فقاعات سايحة': 'Metaballs', 'التوهج': 'Glow',
  'صواريخ': 'Fireworks', 'صواريخ في الثانية': 'Rockets per second', 'حجم الانفجار': 'Burst size', 'الجاذبية': 'Gravity', 'صاروخ مع كل ضربة': 'Rocket on every beat',
  'سرب': 'Swarm', 'دوامة': 'Spiral', 'عدد الأذرع': 'Arms', 'اللفّ': 'Twist',
  'رادار': 'Radar', 'لفّات في الثانية': 'Turns per second', 'طول الذيل': 'Tail length', 'دواير': 'Rings', 'نقط بتظهر': 'Blips',
  'نقط مية': 'Ripples', 'نقط في الثانية': 'Drops per second', 'سرعة الموجة': 'Wave speed', 'العمر': 'Lifetime', 'نقطة مع كل ضربة': 'Drop on every beat',
  'سحاب ودخان': 'Clouds & smoke', 'التفاصيل': 'Detail', 'التباين': 'Contrast', 'ألوان الباليتة': 'Palette colors', 'إضاءة بس': 'Brightness only',
  // فيديو المحرّك
  '🎞 فيديو المحرّك': '🎞 Engine video', '— من غير فيديو —': '— No video —', '⬆ رفع فيديو': '⬆ Upload video', 'تشغيل': 'Play',
  '⏮ من الأول': '⏮ Restart', 'مسح الملف': 'Delete file', 'مسح الملف من المحرّك؟': 'Delete the file from the engine?',
  'جاري رفع الفيديو…': 'Uploading video…', 'تعذّر رفع الفيديو: ': 'Could not upload the video: ',
  'نوع الملف مش مدعوم (mp4 / webm / mov / mkv)': 'File type not supported (mp4 / webm / mov / mkv)',
  'المصدر اليدوي مشترك بين كل طبقات الفيديو، ويُشغَّل من هذه النافذة (لازم تفضل مفتوحة).': 'The manual source is shared by all video layers and runs from this window (keep it open).',
  'بيشتغل من المشغّل المخفي في البرنامج، حتى لو قفلت الواجهة. الكاميرا أو الملف اليدوي ليهم الأولوية لو اشتغلوا.': 'Played by the hidden player inside the app, even with the UI closed. A camera or manual file takes priority while running.',
  'مفيش مشغّل مخفي: الواجهة دي هي اللي بتشغّله دلوقتي. افتح صفحة /player على جهاز المحرّك أو استخدم نسخة سطح المكتب علشان يشتغل من غير واجهة.': 'No hidden player: this UI is playing it right now. Open the /player page on the engine computer, or use the desktop app, to play it without a UI.',
  // Timecode والتحكم عن بعد
  'LTC (صوت SMPTE)': 'LTC (SMPTE audio)', 'OSC (/am/tc)': 'OSC (/am/tc)', 'التزامن مع Timecode خارجي': 'Following external timecode',
  '🎙 بدء استقبال LTC': '🎙 Start LTC input', '🎙 إيقاف استقبال LTC': '🎙 Stop LTC input', 'تعذّر فتح مدخل الصوت لـ LTC': 'Could not open the audio input for LTC',
  'الـ Timecode شغال${x} — المحرّك بيشغّل الأحداث': 'Timecode running${1} — the engine fires the events',
  ' (${r} إطار/ث)': ' (${1} fps)', 'الـ Timecode شغال — المحرّك بيشغّل الأحداث': 'Timecode running — the engine fires the events',
  'وصّل خرج الـ LTC لمدخل الصوت (Line in) واضغط "بدء استقبال"، والصفحة دي لازم تفضل مفتوحة': 'Connect the LTC output to an audio input (line in) and press "Start". Keep this page open.',
  'في انتظار Art-Net Timecode على المنفذ 6454 — المحرّك بيستقبله بنفسه حتى لو الواجهة مقفولة': 'Waiting for Art-Net Timecode on port 6454. The engine receives it itself, even with the UI closed.',
  'ابعت /am/tc <ثواني> على منفذ OSC (فعّله من الإعدادات)': 'Send /am/tc <seconds> to the OSC port (enable it in Settings)',
  '📡 التحكم عن بعد (OSC و HTTP)': '📡 Remote control (OSC & HTTP)', ' استقبال OSC': ' Receive OSC', 'المنفذ (UDP) ': 'Port (UDP) ',
  'خطأ: ': 'Error: ', 'شغال على المنفذ ${p} · ${n} رسالة': 'Listening on port ${1} · ${2} messages', 'مقفول': 'Off',
  'OSC من غير كلمة سر: شغّله بس على شبكة موثوقة. كل العناوين بتبدأ بـ /am/ — مثلًا /am/place 3 أو /am/master 0.5. ': 'OSC has no password: only enable it on a trusted network. All addresses start with /am/, e.g. /am/place 3 or /am/master 0.5. ',
  'الـ HTTP API محمي بكلمة السر (للأجهزة التانية): ': 'The HTTP API uses the password (for other devices): ',
  'OSC: /am/… · HTTP: /api/do/…': 'OSC: /am/… · HTTP: /api/do/…',
  'تشغيل مشهد من البنك (1..480)': 'Play a scene from the bank (1..480)', 'تشغيل مشهد (زرار)': 'Play a scene (button)',
  'انتقال تلقائي للـ Deck التاني': 'Auto fade to the other deck', 'قائمة التشغيل': 'Cue list', 'الإيقاع': 'Tempo',
  'مشهد منطقة رقم N (0 = إطفاء)': 'Scene of zone N (0 = off)', 'شفافية طبقة (A أو B، رقم الطبقة من 1)': 'Layer opacity (A or B, layer number from 1)',
  'تشغيل/إطفاء طبقة': 'Layer on/off', 'وقت Timecode للتايم لاين (OSC بس)': 'Timecode time for the timeline (OSC only)',
  'كلمة سر': 'Password', 'حفظ': 'Save', 'tc ثواني': 'tc seconds', 'autofade [ث]': 'autofade [s]', 'الإرسال للشاشات': 'Output to screens', 'تجميد': 'Freeze',
  // 3D
  'نفس الصورة في كل الشرايح': 'Same image on every slice', 'الصورة بتمشي للخلف (تأخير)': 'Image travels backwards (delay)', 'بتخفت للخلف': 'Fades towards the back',
  'الشريحة الأمامية بس': 'Front slice only', 'الشريحة الخلفية بس': 'Back slice only',
  '3D كرة': '3D sphere', '3D سطح بيلف': '3D rotating plane', '3D سحاب': '3D clouds', '3D مطر': '3D rain',
  'سُمك القشرة': 'Shell thickness', 'بتكبر وتصغر': 'Pulsing',
  '🧊 مؤثر 3D: بيرسم الحجم كله بنفسه.': '🧊 3D effect: it draws the whole volume itself.', '🧊 العمق': '🧊 Depth',
  'التأخير بين الشرايح': 'Delay between slices', '${v} ث': '${1} s',
  'العرض × الارتفاع × العمق': 'Width × height × depth', 'العمق: عدد الشرايح (1 = شاشة عادية)': 'Depth: number of slices (1 = flat screen)',
  'عرض المصفوفة 3D أو الشرايح جنب بعض': 'Show the matrix in 3D or as stacked slices',
  '${w} × ${h} × ${d} بكسل': '${1} × ${2} × ${3} px',
  'العمق أكبر من 1 = مصفوفة 3D (مكعب LED): الشرايح بتتعامل في الباتش كأنها فوق بعض — الشريحة z بتبدأ من الصف z × الارتفاع. المؤثرات العادية بتتوزع على الشرايح حسب إعداد "العمق" في كل طبقة، ومؤثرات 3D بترسم الحجم كله.': 'Depth above 1 = 3D matrix (LED cube): in the patch the slices are stacked on top of each other, slice z starts at row z × height. Normal effects are spread over the slices by each layer\'s "Depth" setting; 3D effects draw the whole volume.',
  // مكتبة الأجهزة
  'شريط / بكسل RGB (WS2811 وغيره)': 'RGB strip / pixel (WS2811 etc.)', 'بكسل GRB (WS2812B)': 'GRB pixel (WS2812B)', 'بكسل BGR': 'BGR pixel',
  'بكسل RGBW (SK6812)': 'RGBW pixel (SK6812)', 'بكسل GRBW': 'GRBW pixel', 'لون واحد (أبيض)': 'Single colour (white)', 'ديمر واحد (لمبة عادية)': 'Single dimmer (plain lamp)',
  'بار LED: ديمر + RGB (4 قنوات)': 'LED bar: dimmer + RGB (4 ch)', 'بار LED: RGB + ديمر': 'LED bar: RGB + dimmer',
  'بار LED: ديمر + RGB + ستروب (5 قنوات)': 'LED bar: dimmer + RGB + strobe (5 ch)', 'بار LED: ديمر + RGBW + ستروب (8 قنوات)': 'LED bar: dimmer + RGBW + strobe (8 ch)',
  'بار LED: RGBW + كهرماني (5 قنوات)': 'LED bar: RGBW + amber (5 ch)', 'بار LED: RGBWA + UV (6 قنوات)': 'LED bar: RGBWA + UV (6 ch)',
  'بار LED: ديمر + RGBWA + UV + ستروب (10 قنوات)': 'LED bar: dimmer + RGBWA + UV + strobe (10 ch)',
  'كشاف Wash: ديمر + ستروب + RGBW (7 قنوات)': 'Wash light: dimmer + strobe + RGBW (7 ch)', 'جهاز CMY': 'CMY fixture',
  'ترتيب القنوات': 'Channel layout', 'الجهاز / القنوات': 'Fixture / channels', 'ترتيب حر…': 'Custom layout…',
  'ترتيب القنوات (حرف لكل قناة):\nR G B أحمر/أخضر/أزرق · W أبيض · A كهرماني · U بنفسجي UV · C M Y · D ديمر · S ستروب مفتوح · F ثابت 255 · 0 ثابت صفر\nمثال: DRGBWS00': 'Channel layout (one letter per channel):\nR G B red/green/blue · W white · A amber · U UV · C M Y · D dimmer · S strobe open · F fixed 255 · 0 fixed zero\nExample: DRGBWS00',
  // التسجيل والتشغيل المستقل
  'تشغيل تسجيل (متكرر)': 'Play a recording (loop)', 'التسجيل': 'Recording', 'اختار تسجيل': 'Choose a recording',
  '⏺ تسجيل الخرج والتشغيل المستقل': '⏺ Output recording & standalone playback', 'اسم التسجيل (اختياري)': 'Recording name (optional)',
  '⏹ إيقاف التسجيل': '⏹ Stop recording', '⏺ تسجيل': '⏺ Record', '⏹ إيقاف التشغيل': '⏹ Stop playback',
  '▶ تشغيل': '▶ Play', '🔁 متكرر': '🔁 Loop', '⬇ تنزيل': '⬇ Download', 'مسح التسجيل؟': 'Delete the recording?', 'الحجم': 'Size',
  'مفيش تسجيل أو تشغيل دلوقتي': 'Not recording or playing',
  '⏺ بيسجّل ${n} — ${t} · ${s} قبل الضغط': '⏺ Recording ${1} — ${2} · ${3} before compression',
  '▶ بيشغّل ${n} — ${t}': '▶ Playing ${1} — ${2}',
  'التسجيل بيحفظ قنوات DMX اللي خارجة بالظبط (كل المؤثرات والمشاهد والانتقالات). التشغيل بيبعتها زي ما هي بدل المؤثرات — لازم "الإرسال" يكون شغال. ': 'A recording stores the exact DMX output (all effects, scenes and transitions). Playback sends it as-is instead of the effects; "Output" must be on. ',
  'ممكن كمان تشغّله من غير البرنامج خالص على أي جهاز عليه Node.js (زي Raspberry Pi): ': 'It can also play without the app on any machine with Node.js (e.g. a Raspberry Pi): ',
  // محرّر الباليتات
  'محرّر الباليتات (تدرّج ألوان خاص)': 'Palette editor (custom gradients)', 'تدرّج جديد': 'New gradient', '+ باليتة': '+ Palette',
  'الباليتات دي بتظهر في اختيار "الباليتة" في كل المؤثرات وعليها 🎨.': 'These palettes appear in every effect\'s "Palette" choice, marked with 🎨.',
  '${n} (نسخة)': '${1} (copy)', 'باليتة ${n}': 'Palette ${1}', 'باليتة': 'Palette', 'نسخة': 'Duplicate', '✕ مسح': '✕ Delete',
  'اضغط على الشريط علشان تضيف نقطة لون، واسحب النقط علشان تحركها': 'Click the bar to add a color point, drag the points to move them',
  'مسح الباليتة؟ الطبقات اللي بتستخدمها هترجع لقوس قزح.': 'Delete the palette? Layers using it go back to rainbow.',
  'النقطة ${i} من ${n}': 'Point ${1} of ${2}', 'اللون ': 'Color ', 'المكان % ': 'Position % ', '✕ مسح النقطة': '✕ Delete point',
  // سطوع كل Deck
  'سطوع Deck A (فيدر)': 'Deck A level (fader)', 'سطوع Deck B (فيدر)': 'Deck B level (fader)',
  'سطوع Deck A (و level/B لـ Deck B)': 'Deck A level (and level/B for Deck B)',
  'سطوع Deck A لوحده (قبل الكروس فيدر والماستر)': 'Deck A level on its own (before the crossfader and master)',
  'سطوع Deck B لوحده (قبل الكروس فيدر والماستر)': 'Deck B level on its own (before the crossfader and master)',
  // صفحات بنك المشاهد
  'الصفحة:': 'Page:', '${n} مشهد': '${1} scenes',
  // كارت التشغيل المستقل
  '💾 كارت مستقل': '💾 Standalone card', '💾 كارت التشغيل المستقل — العروض': '💾 Standalone playback card — shows',
  'البرنامج بيحسب العروض دي فريم فريم ويحطها على كارت SD أو فلاشة. المشغّل المستقل (Raspberry Pi أو أي جهاز) بيشغّلها لوحده ويبعتها Art-Net للكونترولرات من غير كمبيوتر. المؤثرات اللي محتاجة صوت أو كاميرا أو فيديو مباشر مش بتتسجل.': 'The app renders these shows frame by frame and puts them on an SD card or USB stick. The standalone player (a Raspberry Pi or any machine) plays them by itself and sends Art-Net to the controllers with no computer. Effects that need live audio, camera or video are not captured.',
  'مشهد من البنك': 'Scene from the bank', 'تسجيل جاهز': 'Existing recording', 'بالترتيب': 'In order', 'عرض واحد متكرر': 'One show, looped',
  '+ مشهد': '+ Scene', '+ قائمة التشغيل': '+ Cue list', '+ تسجيل': '+ Recording', '+ كل المشاهد': '+ All scenes',
  'كل المشاهد اللي في البنك، كل واحد دقيقة': 'Every scene in the bank, one minute each',
  'النوع': 'Type', 'المحتوى': 'Content', 'المدة (ث)': 'Duration (s)', 'التكرار': 'Repeat', 'الترتيب': 'Order', 'العرض': 'Show',
  '0 = بلا نهاية': '0 = forever', 'الاسم (اختياري)': 'Name (optional)', 'لفّة': 'cycles', '${n} خطوة': '${1} steps',
  'أضف عروض للكارت.': 'Add shows to the card.', 'اسم الكارت ': 'Card name ',
  'المدة الكلية لدورة واحدة: ${t}': 'Total length of one pass: ${1}',
  'التشغيل على الكارت': 'Playback on the card', 'يرجع للأول في الآخر': 'Loop back to the start', 'يبدأ من': 'Start with',
  'يشتغل أول ما الجهاز يفتح': 'Start as soon as the player boots', 'جدول المواعيد': 'Schedule',
  'جدول المواعيد بيتنقل من تبويب "التشغيل لوحده" (${n} ميعاد): تشغيل مشهد = تشغيل العرض بتاعه لو موجود على الكارت، والإطفاء = إيقاف، ورجوع النور = يكمّل.': 'The schedule is taken from the "Unattended" tab (${1} events): playing a scene plays its show if it is on the card, blackout = stop, lights back on = resume.',
  'الكونترولرات والتحكم': 'Controllers and control', 'IP في الباتش': 'IP in the patch', 'IP على الكارت': 'IP on the card', '(بث)': '(broadcast)', 'زي ما هو': 'unchanged',
  'صفحة التحكم (منفذ)': 'Control page (port)', 'رقم سري للصفحة': 'Page PIN', 'منفذ OSC (0 = مقفول)': 'OSC port (0 = off)', 'من غير': 'none',
  'لو الكونترولرات على الموقع عناوينها غير اللي في الباتش، اكتب العنوان الجديد. صفحة التحكم في المشغّل: http://<IP المشغّل>:<المنفذ>': 'If the controllers on site have different addresses than in the patch, enter the new address. The player control page: http://<player IP>:<port>',
  'الباتش فيه USB-DMX: المشغّل المستقل هيبعت على نفس اسم المنفذ، فلو مختلف على جهاز المشغّل غيّره من صفحة المشغّل.': 'The patch uses USB-DMX: the standalone player sends to the same port name, so change it if it differs on the player.',
  'التصدير': 'Export', 'جاري حساب العروض… ': 'Rendering shows… ', '📦 تصدير (ملف zip)': '📦 Export (zip file)',
  '💾 كتابة على الكارت': '💾 Write to card', '💾 كتابة على الكارت مباشرة…': '💾 Write straight to the card…', 'مثلًا E:\\ أو /media/usb': 'e.g. E:\\ or /media/usb',
  '⬇ تنزيل ${n}.zip (${s})': '⬇ Download ${1}.zip (${2})', ' ✔ اتكتب على: ${p}': ' ✔ Written to: ${1}',
  'هيتكتب فولدر ARABMATRIX على ${p} (ولو موجود هيتمسح القديم). نكمّل؟': 'An ARABMATRIX folder will be written to ${1} (an old one there is replaced). Continue?',
  'لو نزّلت ملف zip: فكّه على أول الكارت أو الفلاشة (لازم فولدر ARABMATRIX يبقى على أول الكارت). على Raspberry Pi ممكن كمان تحط فولدر ARABMATRIX في قسم boot على نفس كارت النظام، وده بيتفتح عادي من ويندوز.': 'If you downloaded the zip: extract it to the root of the card or USB stick (the ARABMATRIX folder must be at the top). On a Raspberry Pi you can also put the ARABMATRIX folder on the boot partition of the system card, which opens normally on Windows.',
  'السطوع': 'Brightness', 'تعذّر التصدير: ': 'Export failed: ', 'الكارت جاهز ✔': 'Card ready ✔', 'الكارت جاهز للتنزيل ✔': 'Card ready to download ✔',
  '#${i}: التسجيل مش موجود': '#${1}: recording not found', '#${i}: الخانة ${p} فاضية في بنك المشاهد': '#${1}: slot ${2} in the scene bank is empty',
  '#${i}: قائمة التشغيل فاضية': '#${1}: the cue list is empty', 'أضف عرض واحد على الأقل': 'Add at least one show', 'المكان مش موجود': 'The folder does not exist',
  'فيه تصدير شغال دلوقتي': 'An export is already running', 'الكتابة على الكارت من الجهاز ده بس': 'Writing to a card works from this machine only',
  'تسجيل الخرج / إيقاف التسجيل والتشغيل': 'Record output / stop recording and playback',
  'وقّف التسجيل أو التشغيل الحالي الأول': 'Stop the current recording or playback first', 'اسم مش صالح': 'Invalid name',
  'التسجيل مش موجود': 'Recording not found', 'وقّف التسجيل الأول': 'Stop recording first',
};

// كلمات بتتغير جوه أي نص (أسماء افتراضية وفواصل عربية)
const PARTS = [
  [/مشهد (\d+)/g, 'Scene $1'], [/خرج (\d+)/g, 'Output $1'], [/حر (\d+)/g, 'Free $1'], [/إعداد (\d+)/g, 'Preset $1'],
  [/، /g, ', '], [/؟/g, '?'],
];

const AR = /[؀-ۿ]/;
const exact = new Map();
const patterns = [], generic = [];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s) => s.replace(/\s+/g, ' ').trim();

for (const [ar, en] of Object.entries(EN)) {
  if (!ar.includes('${')) { exact.set(norm(ar), en); continue; }
  // كل ${...} في الأصل بيبقى (.+?)، وفي الإنجليزي ${1} ${2}... بالترتيب
  const parts = norm(ar).split(/\$\{[^}]*\}/);
  const re = new RegExp('^' + parts.map(esc).join('(.+?)') + '$');
  (ar.startsWith('${') ? generic : patterns).push([re, en]);
}

function byPattern(list, key) {
  for (const [re, en] of list) {
    const m = key.match(re);
    if (m) return en.replace(/\$\{(\d+)\}/g, (_, n) => tr(m[+n] ?? ''));
  }
  return null;
}

export function tr(text) {
  if (lang !== 'en' || text == null) return text;
  const s = String(text);
  if (!AR.test(s)) return s;
  const lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
  const key = norm(s);
  // الترتيب: نص كامل ← نمط محدد ← تقسيم على " · " ← نمط عام (رقم + نص) ← كلمات جوه النص
  let out = exact.get(key) ?? byPattern(patterns, key);
  if (out == null && key.includes(' · ')) out = key.split(' · ').map((p) => tr(p)).join(' · ');
  if (out == null) out = byPattern(generic, key);
  if (out == null) {
    out = key;
    for (const [re, rep] of PARTS) out = out.replace(re, rep);
  }
  return lead + out + trail;
}

// ---------- تطبيق اللغة على الصفحة ----------
let lang = 'ar';
const ATTRS = ['title', 'placeholder', 'aria-label'];
const originals = new WeakMap(); // النص العربي الأصلي لكل عقدة، علشان نرجعه لو اللغة اتغيرت

function fixText(node) {
  const cur = node.nodeValue;
  const orig = originals.get(node);
  // لو الكود غيّر النص من بره، النص الجديد هو الأصل
  const src = orig && orig.out === cur ? orig.src : cur;
  if (!AR.test(src)) { originals.delete(node); return; }
  const out = tr(src);
  originals.set(node, { src, out });
  if (out !== cur) node.nodeValue = out;
}
function fixAttrs(el) {
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const key = 'data-ar-' + a;
    const cur = el.getAttribute(a);
    let src = el.getAttribute(key);
    if (src == null || el.getAttribute('data-en-' + a) !== cur) src = cur;
    if (!AR.test(src)) continue;
    const out = tr(src);
    el.setAttribute(key, src);
    el.setAttribute('data-en-' + a, out);
    if (out !== cur) el.setAttribute(a, out);
  }
}
function walk(root) {
  if (root.nodeType === 3) { if (!isCode(root.parentNode)) fixText(root); return; }
  if (root.nodeType !== 1 || isCode(root)) return;
  fixAttrs(root);
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && isCode(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = it.nextNode(); n; n = it.nextNode()) n.nodeType === 3 ? fixText(n) : fixAttrs(n);
}
// محتوى المستخدم (الكود والنصوص اللي بيكتبها) ما بيتترجمش
const isCode = (el) => el && el.nodeType === 1 && (el.tagName === 'TEXTAREA' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.hasAttribute('data-no-tr'));

let observer = null;
export function setLang(l) {
  lang = l === 'en' ? 'en' : 'ar';
  try { localStorage.setItem('pm-lang', lang); } catch {}
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'en' ? 'ltr' : 'rtl';
  if (window.desktop && window.desktop.setLang) window.desktop.setLang(lang); // قائمة نسخة سطح المكتب
  if (lang === 'en') {
    walk(document.body);
    document.title = tr(document.title);
    if (!observer) {
      observer = new MutationObserver((list) => {
        for (const m of list) {
          if (m.type === 'characterData') { if (!isCode(m.target.parentNode)) fixText(m.target); }
          else if (m.type === 'attributes') fixAttrs(m.target);
          else m.addedNodes.forEach(walk);
        }
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }
  }
}
export const getLang = () => lang;

export function initialLang() {
  try { const s = localStorage.getItem('pm-lang'); if (s) return s; } catch {}
  return 'ar';
}

// رسائل المتصفح (confirm / prompt / alert) بتتترجم برضه
for (const fn of ['confirm', 'prompt', 'alert']) {
  const orig = window[fn].bind(window);
  window[fn] = (msg, ...rest) => orig(tr(msg), ...rest.map((r) => (fn === 'prompt' ? tr(r) : r)));
}

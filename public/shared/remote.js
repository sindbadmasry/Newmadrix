// التحكم عن بعد: قايمة أوامر OSC و HTTP (المحرّك بينفّذها في server.js › control)
export const REMOTE_HELP = [
  ['master 0..1', 'الماستر'],
  ['level/A 0..1', 'سطوع Deck A (و level/B لـ Deck B)'],
  ['crossfader 0..1', 'الكروس فيدر'],
  ['blackout 0|1', 'إطفاء كامل'],
  ['freeze 0|1', 'تجميد'],
  ['output 0|1', 'الإرسال للشاشات'],
  ['place N [fade]', 'تشغيل مشهد من البنك (1..480)'],
  ['place/N', 'تشغيل مشهد (زرار)'],
  ['autofade [sec]', 'انتقال تلقائي للـ Deck التاني'],
  ['cue/go · cue/stop', 'قائمة التشغيل'],
  ['tap · bpm N', 'الإيقاع'],
  ['zone/N/place M', 'مشهد منطقة رقم N (0 = إطفاء)'],
  ['layer/A/N/opacity 0..1', 'شفافية طبقة (A أو B، رقم الطبقة من 1)'],
  ['layer/A/N/on 0|1', 'تشغيل/إطفاء طبقة'],
  ['rec/start · rec/stop', 'تسجيل الخرج / إيقاف التسجيل والتشغيل'],
  ['tc <sec>', 'وقت Timecode للتايم لاين (OSC بس)'],
];

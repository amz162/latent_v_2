/**
 * Task 152 — Seekhna (Learn) lessons. Task 154d — trilingual.
 *
 * Short, layman-tone explainers in all 3 app languages (en / roman_urdu /
 * urdu). Har lesson roz-marra ki zindagi ki misaal se shuru hota hai aur
 * aakhir mein finance ka concept khulta hai — bilkul waisay jaisay hamare
 * faceless channel ki videos karti hain. `psxNote` har concept ko PSX
 * investing se jodta hai. Video versions jald aa rahe hain; filhal ye
 * text lessons hain.
 */

export type LocalizedText = { en: string; roman_urdu: string; urdu: string };
export type LocalizedBody = { en: string[]; roman_urdu: string[]; urdu: string[] };

export type Lesson = {
  slug: string;
  title: LocalizedText;
  minutes: number;
  summary: LocalizedText;
  body: LocalizedBody;
  psxNote: LocalizedText;
};

export const LESSONS: Lesson[] = [
  {
    slug: "minimum-payment-trap",
    title: {
      en: "The Minimum Payment Trap",
      roman_urdu: "Minimum Payment ka Jaal",
      urdu: "کم از کم ادائیگی کا جال",
    },
    minutes: 3,
    summary: {
      en: "Your credit card bill arrived and you only paid the 'minimum payment' — you barely felt the rest. That small convenience quietly turns into years of debt.",
      roman_urdu:
        "Credit card ka bill aya aur aap ne sirf 'minimum payment' bhar di — baaki mehsoos bhi nahi hua. Yehi chhoti si aasani saalon ka qarz ban jati hai.",
      urdu: "کریڈٹ کارڈ کا بل آیا اور آپ نے صرف 'کم از کم ادائیگی' بھر دی — باقی کا احساس بھی نہیں ہوا۔ یہی چھوٹی سی آسانی سالوں کا قرض بن جاتی ہے۔",
    },
    body: {
      en: [
        "Imagine you shopped for Rs 100,000 on your credit card. At the end of the month the bill arrived, and written on it in big letters was: 'Minimum Payment: only Rs 5,000'. You were delighted — such a big purchase, and only five thousand to pay right now!",
        "You paid the Rs 5,000. Next month the bill came again — this time, along with the remaining Rs 95,000, some extra amount had been added too. You paid the minimum again. This went on and on, and every month the bill stayed almost the same instead of shrinking.",
        "What actually happened: the minimum payment is only a very small part of the actual debt. On the remaining amount the bank charges interest every month — credit card interest is usually 35–42% per year, higher than almost any ordinary loan in Pakistan.",
        "Do the math: on a Rs 100,000 debt, if you keep paying only the minimum, it can take you years to clear it, and by the end you will have paid close to double the original amount. Something that cost Rs 100,000 ended up costing Rs 180,000–200,000.",
        "The bank offers you the minimum payment so that you don't 'default', but the debt stretches on — because the longer the debt, the more interest, and interest is the bank's earnings. The minimum payment is not your convenience; it is the bank's business.",
        "The rule is simple: use a credit card like a debit card — spend only what you can pay in full that same month. And if you have fallen into debt, always pay more than the minimum; every extra rupee directly reduces the principal and shrinks the mountain of interest.",
      ],
      roman_urdu: [
        "Faraz karein aap ne credit card se Rs 100,000 ki shopping ki. Mahine ke aakhir mein bill aya, aur us par bare bare alfaaz mein likha tha: 'Minimum Payment: sirf Rs 5,000'. Aap khush ho gaye — itni bari shopping, aur abhi sirf paanch hazaar dene hain!",
        "Aap ne Rs 5,000 bhar diye. Agle mahine phir bill aya — is dafa baaki Rs 95,000 ke saath kuch aur rakam bhi jur gayi. Aap ne phir minimum bhar dia. Ye silsila chalta raha, aur har mahine bill kam honay ke bajaye taqreeban waisa hi raha.",
        "Asal mein hua ye: minimum payment asal qarz ka bohat chhota hissa hoti hai. Baaki rakam par bank har mahine sood (interest) lagata hai — credit card ka sood aam tor par saal ka 35–42% hota hai, jo Pakistan ke kisi bhi aam qarz se zyada hai.",
        "Hisab laga kar dekhein: Rs 100,000 ke qarz par sirf minimum bharte rahen to aap ko ye qarz utarne mein kai saal lag sakte hain, aur aakhir mein aap asal rakam se dugni ke qareeb ada kar chuke honge. Jo cheez Rs 100,000 ki thi, wo Rs 180,000–200,000 ki par gayi.",
        "Bank aap ko minimum payment is liye pesh karta hai taake aap 'default' na karein, lekin qarz lamba khinchay — kyun ke jitna lamba qarz, utna zyada sood, aur sood hi bank ki kamai hai. Minimum payment aap ki sahulat nahi, bank ki dukaan hai.",
        "Qaida simple hai: credit card ko debit card samajh kar istemal karein — utna hi kharch karein jitna aap usi mahine poora bhar sakte hain. Aur agar qarz parh gaya hai to minimum se hamesha zyada bharein; har extra rupiya seedha asal qarz kam karta hai aur sood ka pahar chhota hota hai.",
      ],
      urdu: [
        "فرض کریں آپ نے کریڈٹ کارڈ سے ایک لاکھ روپے کی خریداری کی۔ مہینے کے آخر میں بل آیا، اور اس پر بڑے بڑے الفاظ میں لکھا تھا: 'کم از کم ادائیگی: صرف پانچ ہزار روپے'۔ آپ خوش ہو گئے — اتنی بڑی خریداری، اور ابھی صرف پانچ ہزار دینے ہیں!",
        "آپ نے پانچ ہزار بھر دیے۔ اگلے مہینے پھر بل آیا — اس دفعہ باقی پچانوے ہزار کے ساتھ کچھ اور رقم بھی جڑ گئی۔ آپ نے پھر کم از کم ادائیگی بھر دی۔ یہ سلسلہ چلتا رہا، اور ہر مہینے بل کم ہونے کے بجائے تقریباً ویسا ہی رہا۔",
        "اصل میں ہوا یہ: کم از کم ادائیگی اصل قرض کا بہت چھوٹا حصہ ہوتی ہے۔ باقی رقم پر بینک ہر مہینے سود لگاتا ہے — کریڈٹ کارڈ کا سود عام طور پر سال کا ۳۵ تا ۴۲ فیصد ہوتا ہے، جو پاکستان کے کسی بھی عام قرض سے زیادہ ہے۔",
        "حساب لگا کر دیکھیں: ایک لاکھ روپے کے قرض پر صرف کم از کم ادائیگی بھرتے رہیں تو آپ کو یہ قرض اتارنے میں کئی سال لگ سکتے ہیں، اور آخر میں آپ اصل رقم سے دگنی کے قریب ادا کر چکے ہوں گے۔ جو چیز ایک لاکھ کی تھی، وہ ایک لاکھ اسی ہزار تا دو لاکھ کی پڑ گئی۔",
        "بینک آپ کو کم از کم ادائیگی اس لیے پیش کرتا ہے تاکہ آپ 'ڈیفالٹ' نہ کریں، لیکن قرض لمبا کھنچے — کیونکہ جتنا لمبا قرض، اتنا زیادہ سود، اور سود ہی بینک کی کمائی ہے۔ کم از کم ادائیگی آپ کی سہولت نہیں، بینک کی دکان ہے۔",
        "قاعدہ سادہ ہے: کریڈٹ کارڈ کو ڈیبٹ کارڈ سمجھ کر استعمال کریں — اتنا ہی خرچ کریں جتنا آپ اسی مہینے پورا بھر سکتے ہیں۔ اور اگر قرض پڑ گیا ہے تو کم از کم سے ہمیشہ زیادہ بھریں؛ ہر اضافی روپیہ سیدھا اصل قرض کم کرتا ہے اور سود کا پہاڑ چھوٹا ہوتا ہے۔",
      ],
    },
    psxNote: {
      en: "The first lesson before PSX: anyone carrying credit card debt should pay it off first. Against 40% interest, no stock or fund can give you a guaranteed 40% return — paying off debt is itself the best 'investment'.",
      roman_urdu:
        "PSX se pehla sabak: jis ke paas credit card ka qarz ho, usay pehle wo utarna chahiye. 40% sood ke muqable mein koi stock ya fund aap ko yaqeeni 40% munafa nahi de sakta — qarz utarna hi sab se behtareen 'investment' hai.",
      urdu: "پی ایس ایکس سے پہلا سبق: جس کے پاس کریڈٹ کارڈ کا قرض ہو، اسے پہلے وہ اتارنا چاہیے۔ ۴۰ فیصد سود کے مقابلے میں کوئی اسٹاک یا فنڈ آپ کو یقینی ۴۰ فیصد منافع نہیں دے سکتا — قرض اتارنا ہی سب سے بہترین 'سرمایہ کاری' ہے۔",
    },
  },
  {
    slug: "compound-interest",
    title: {
      en: "Compound Interest — The Magic of Time",
      roman_urdu: "Compound Interest — Waqt ka Jadu",
      urdu: "کمپاؤنڈ انٹرسٹ — وقت کا جادو",
    },
    minutes: 3,
    summary: {
      en: "A small seed becomes a tree over the years. Money works the same way — when profit keeps earning profit, time becomes your biggest friend.",
      roman_urdu:
        "Aik chhota sa beej saalon mein darakht banta hai. Paisa bhi aisa hi hai — munafa par munafa milta rahe to waqt aap ka sab se bara dost ban jata hai.",
      urdu: "ایک چھوٹا سا بیج سالوں میں درخت بنتا ہے۔ پیسہ بھی ایسا ہی ہے — منافع پر منافع ملتا رہے تو وقت آپ کا سب سے بڑا دوست بن جاتا ہے۔",
    },
    body: {
      en: [
        "This is the story of two friends. Ali started saving Rs 10,000 every month at the age of 25. Bilal said, 'there's still time', and started the same thing at 35 — but with double the amount, Rs 20,000 a month.",
        "Assume both kept earning an average of 12% per year. At age 60, who would have more? Bilal had deposited more money in total — but Ali won. Because Ali's money got more time, and time is the real player in this game.",
        "The reason is compound interest: in the first year you earn profit on your principal, in the second year on the principal plus the first profit, in the third year on the principal plus two years of profit. Like a snowball rolling down a mountain, growing as it goes — exactly the same.",
        "A simple calculation: if Rs 100,000 grows at 12% a year, in 10 years it becomes about Rs 311,000, in 20 years Rs 965,000, and in 30 years about Rs 3 million. Notice — the growth in the last 10 years is more than in the first 20. This is the 'magic', but it only works for the patient.",
        "That is why they say the most important thing in investing is not 'how much you put in' but 'when you started'. Someone who starts late falls behind even by putting in double.",
        "But there is one condition: if you take the profit out midway and spend it, the snowball stays small. Compounding works only for those who reinvest the profit and forget about it — for years.",
      ],
      roman_urdu: [
        "Do doston ki kahani hai. Ali ne 25 saal ki umar mein har mahine Rs 10,000 bachana shuru kia. Bilal ne kaha, 'abhi umar pari hai', aur us ne yehi kaam 35 saal ki umar se shuru kia — lekin dugni rakam, Rs 20,000 mahina.",
        "Dono ko farz karein har saal ausatan 12% munafa milta raha. 60 saal ki umar par kis ke paas zyada hoga? Bilal ne kul zyada paisa jama kia tha — lekin jeeta Ali. Kyun ke Ali ke paise ko zyada waqt mila, aur waqt hi is khel ka asal khiladi hai.",
        "Is ki wajah compound interest hai: pehle saal aap ke asal paise par munafa milta hai, dusre saal asal + pehle munafe par, teesre saal asal + do saalon ke munafe par. Barf ka gola pahar se ludhakta hua bara hota jata hai — bilkul waisa hi.",
        "Aik asaan hisab: Rs 100,000 agar 12% saalana se barhe, to 10 saal mein taqreeban Rs 311,000, 20 saal mein Rs 965,000 aur 30 saal mein taqreeban Rs 30 lakh ho jata hai. Gaur karein — aakhir ke 10 saalon mein izafa pehle 20 saalon se zyada hai. Yehi 'jadu' hai, lekin ye jadu sirf sabr walon ke liye kaam karta hai.",
        "Isi liye kehte hain ke investing mein sab se ahem cheez 'kitna lagaya' nahi, 'kab shuru kia' hai. Der se shuru karne wala dugna laga kar bhi peeche reh jata hai.",
        "Lekin aik shart hai: munafe ko beech mein nikal kar kharch kar dia to gola chhota reh jayega. Compounding unhi ke liye kaam karti hai jo munafe ko dobara laga kar bhool jate hain — saalon ke liye.",
      ],
      urdu: [
        "دو دوستوں کی کہانی ہے۔ علی نے ۲۵ سال کی عمر میں ہر مہینے دس ہزار روپے بچانا شروع کیا۔ بلال نے کہا، 'ابھی عمر پڑی ہے'، اور اس نے یہی کام ۳۵ سال کی عمر سے شروع کیا — لیکن دگنی رقم، بیس ہزار روپے ماہانہ۔",
        "دونوں کو فرض کریں ہر سال اوسطاً ۱۲ فیصد منافع ملتا رہا۔ ۶۰ سال کی عمر پر کس کے پاس زیادہ ہوگا؟ بلال نے کل زیادہ پیسہ جمع کیا تھا — لیکن جیتا علی۔ کیونکہ علی کے پیسے کو زیادہ وقت ملا، اور وقت ہی اس کھیل کا اصل کھلاڑی ہے۔",
        "اس کی وجہ کمپاؤنڈ انٹرسٹ ہے: پہلے سال آپ کے اصل پیسے پر منافع ملتا ہے، دوسرے سال اصل + پہلے منافع پر، تیسرے سال اصل + دو سالوں کے منافع پر۔ برف کا گولا پہاڑ سے لڑھکتا ہوا بڑا ہوتا جاتا ہے — بالکل ویسا ہی۔",
        "ایک آسان حساب: ایک لاکھ روپے اگر ۱۲ فیصد سالانہ سے بڑھے، تو ۱۰ سال میں تقریباً تین لاکھ گیارہ ہزار، ۲۰ سال میں نو لاکھ پینسٹھ ہزار اور ۳۰ سال میں تقریباً ۳۰ لاکھ ہو جاتا ہے۔ غور کریں — آخر کے ۱۰ سالوں میں اضافہ پہلے ۲۰ سالوں سے زیادہ ہے۔ یہی 'جادو' ہے، لیکن یہ جادو صرف صبر والوں کے لیے کام کرتا ہے۔",
        "اسی لیے کہتے ہیں کہ سرمایہ کاری میں سب سے اہم چیز 'کتنا لگایا' نہیں، 'کب شروع کیا' ہے۔ دیر سے شروع کرنے والا دگنا لگا کر بھی پیچھے رہ جاتا ہے۔",
        "لیکن ایک شرط ہے: منافع کو بیچ میں نکال کر خرچ کر دیا تو گولا چھوٹا رہ جائے گا۔ کمپاؤنڈنگ انہی کے لیے کام کرتی ہے جو منافع کو دوبارہ لگا کر بھول جاتے ہیں — سالوں کے لیے۔",
      ],
    },
    psxNote: {
      en: "On PSX, the clearest road to compounding is dividends: instead of taking out the dividends of good companies, reinvest them in the same shares. This ten-year habit often builds more than ten years of 'tip hunting'.",
      roman_urdu:
        "PSX mein compounding ka sab se saaf rasta dividend hai: achhi companies ka dividend nikalne ke bajaye unhi shares mein dobara laga dein (reinvest). Das saal ki ye aadat aksar das saal ki 'tip hunting' se zyada bana deti hai.",
      urdu: "پی ایس ایکس میں کمپاؤنڈنگ کا سب سے صاف راستہ ڈیویڈنڈ ہے: اچھی کمپنیوں کا ڈیویڈنڈ نکالنے کے بجائے انہی شیئرز میں دوبارہ لگا دیں (ری انویسٹ)۔ دس سال کی یہ عادت اکثر دس سال کی 'ٹپ ہنٹنگ' سے زیادہ بنا دیتی ہے۔",
    },
  },
  {
    slug: "inflation",
    title: {
      en: "Inflation — The Hidden Thief",
      roman_urdu: "Mehengai — Chhupa Hua Chor",
      urdu: "مہنگائی — چھپا ہوا چور",
    },
    minutes: 3,
    summary: {
      en: "Your money sits safe in the cupboard — nobody is stealing it. Yet every year it buys fewer things than before. Who is the thief?",
      roman_urdu:
        "Aap ke paise almari mein mehfooz pare hain — koi chura nahi raha. Phir bhi har saal un se khareedi ja sakne wali cheezein kam hoti ja rahi hain. Chor kon hai?",
      urdu: "آپ کے پیسے الماری میں محفوظ پڑے ہیں — کوئی چرا نہیں رہا۔ پھر بھی ہر سال ان سے خریدی جا سکنے والی چیزیں کم ہوتی جا رہی ہیں۔ چور کون ہے؟",
    },
    body: {
      en: [
        "The roti that cost Rs 10 in 2015 costs Rs 25–30 today. The petrol that was Rs 70 a litre has gone close to Rs 300. In your grandfather's time, a whole household ran on Rs 5,000 a month — today that barely covers a week's groceries.",
        "This is inflation: the purchasing power of money keeps shrinking with time. The thief is not a person — it is the part of the system that silently eats a piece of your savings every year.",
        "Suppose you kept Rs 1 million in a cupboard or a current account. If inflation is 10% a year, after one year your Rs 1 million will buy only what Rs 900,000 buys today. Less again the next year. The money is complete in count, but shrinking in power.",
        "That is why 'saving money' and 'growing money' are two different things. Only saving means slowly accepting defeat to inflation. If a bank savings account pays 8% and inflation is 12%, your money is actually shrinking 4% every year, not growing.",
        "This is why people all over the world invest — not out of greed, but out of necessity. Becoming rich comes later; the first goal is that the purchasing power of your hard-earned money stays alive over time.",
        "But that does not mean you should throw money at every shiny thing. The right way to fight inflation is investing done with understanding, patience, and within your own risk limits — that is what the rest of this series is for.",
      ],
      roman_urdu: [
        "2015 mein jo roti Rs 10 ki thi, aaj wo Rs 25–30 ki hai. Jo petrol Rs 70 ka liter tha, wo Rs 300 ke qareeb gaya. Aap ke dada ke zamane mein poora ghar mahine ke Rs 5,000 mein chal jata tha — aaj utne mein aik haftay ka rashan mushkil hai.",
        "Ye hai mehengai (inflation): waqt ke saath paisay ki khareedne ki taqat kam hoti jana. Chor koi shakhs nahi — ye system ka woh hissa hai jo khamoshi se har saal aap ki bachat ka aik tukra kha jata hai.",
        "Faraz karein aap ne Rs 10 lakh almari ya current account mein rakhe. Agar mehengai 10% saalana ho, to aik saal baad aap ke 10 lakh sirf utna khareed payenge jitna aaj Rs 9 lakh khareed sakta hai. Dusre saal aur kam. Paisa ginne mein poora hai, taqat mein ghata ja raha hai.",
        "Isi liye 'paisa bachana' aur 'paisa barhana' do alag cheezein hain. Sirf bachana matlab mehengai se haar manna — ahista ahista. Bank ka savings account agar 8% de raha hai aur mehengai 12% hai, to aap ka paisa asal mein har saal 4% kam ho raha hai, barh nahi raha.",
        "Duniya bhar mein log isiliye invest karte hain — lalach mein nahi, majboori mein. Maqsad ameer hona baad mein hai; pehla maqsad ye hai ke aap ki mehnat ki kamai ki taqat waqt ke saath zinda rahe.",
        "Lekin is ka ye matlab nahi ke har chamakti cheez mein paisa daal dein. Mehengai se larne ka sahi tareeqa wohi hai jo samajh kar, sabr se, aur apni risk ki had mein reh kar kia jaye — is series ke baaki lessons isi liye hain.",
      ],
      urdu: [
        "۲۰۱۵ میں جو روٹی دس روپے کی تھی، آج وہ ۲۵ تا ۳۰ روپے کی ہے۔ جو پٹرول ۷۰ روپے لیٹر تھا، وہ ۳۰۰ روپے کے قریب گیا۔ آپ کے دادا کے زمانے میں پورا گھر مہینے کے پانچ ہزار روپے میں چل جاتا تھا — آج اتنے میں ایک ہفتے کا راشن مشکل ہے۔",
        "یہ ہے مہنگائی (انفلیشن): وقت کے ساتھ پیسے کی خریدنے کی طاقت کم ہوتی جانا۔ چور کوئی شخص نہیں — یہ نظام کا وہ حصہ ہے جو خاموشی سے ہر سال آپ کی بچت کا ایک ٹکڑا کھا جاتا ہے۔",
        "فرض کریں آپ نے دس لاکھ روپے الماری یا کرنٹ اکاؤنٹ میں رکھے۔ اگر مہنگائی ۱۰ فیصد سالانہ ہو، تو ایک سال بعد آپ کے دس لاکھ صرف اتنا خرید پائیں گے جتنا آج نو لاکھ خرید سکتا ہے۔ دوسرے سال اور کم۔ پیسہ گننے میں پورا ہے، طاقت میں گھٹتا جا رہا ہے۔",
        "اسی لیے 'پیسہ بچانا' اور 'پیسہ بڑھانا' دو الگ چیزیں ہیں۔ صرف بچانا مطلب مہنگائی سے ہار ماننا — آہستہ آہستہ۔ بینک کا سیونگز اکاؤنٹ اگر ۸ فیصد دے رہا ہے اور مہنگائی ۱۲ فیصد ہے، تو آپ کا پیسہ اصل میں ہر سال ۴ فیصد کم ہو رہا ہے، بڑھ نہیں رہا۔",
        "دنیا بھر میں لوگ اسی لیے سرمایہ کاری کرتے ہیں — لالچ میں نہیں، مجبوری میں۔ مقصد امیر ہونا بعد میں ہے؛ پہلا مقصد یہ ہے کہ آپ کی محنت کی کمائی کی طاقت وقت کے ساتھ زندہ رہے۔",
        "لیکن اس کا یہ مطلب نہیں کہ ہر چمکتی چیز میں پیسہ ڈال دیں۔ مہنگائی سے لڑنے کا صحیح طریقہ وہی ہے جو سمجھ کر، صبر سے، اور اپنی رسک کی حد میں رہ کر کیا جائے — اس سیریز کے باقی اسباق اسی لیے ہیں۔",
      ],
    },
    psxNote: {
      en: "Over long periods, PSX's large companies (KSE-100) have often beaten inflation, but not every year — in some years the market also lags behind inflation. So stock market money should be money you won't need for 3–5 years, not tomorrow's fees.",
      roman_urdu:
        "Lambi muddat mein PSX ki bari companies (KSE-100) ne mehengai ko aksar peeche chora hai, lekin har saal nahi — kuch saal bazaar mehengai se peeche bhi rehta hai. Is liye stock market ka paisa wo ho jo 3–5 saal tak aap ko zaroorat nahi, kal ki fees wala nahi.",
      urdu: "لمبی مدت میں پی ایس ایکس کی بڑی کمپنیوں (کے ایس ای ۱۰۰) نے مہنگائی کو اکثر پیچھے چھوڑا ہے، لیکن ہر سال نہیں — کچھ سال بازار مہنگائی سے پیچھے بھی رہتا ہے۔ اس لیے اسٹاک مارکیٹ کا پیسہ وہ ہو جو ۳ تا ۵ سال تک آپ کو ضرورت نہیں، کل کی فیس والا نہیں۔",
    },
  },
  {
    slug: "emergency-fund",
    title: {
      en: "Emergency Fund — This First, Then Investment",
      roman_urdu: "Emergency Fund — Pehle Ye, Phir Investment",
      urdu: "ایمرجنسی فنڈ — پہلے یہ، پھر سرمایہ کاری",
    },
    minutes: 3,
    summary: {
      en: "The car breaks down, a job is at risk, or a sudden medical expense at home — life gives no warning. An emergency fund is the wall that stops one shock from becoming a disaster.",
      roman_urdu:
        "Gaari kharab, nokri khatre mein, ya ghar mein achanak ilaaj ka kharcha — zindagi warning nahi deti. Emergency fund wo deewar hai jo aik jhatke ko barbaadi banne se rokti hai.",
      urdu: "گاڑی خراب، نوکری خطرے میں، یا گھر میں اچانک علاج کا خرچہ — زندگی وارننگ نہیں دیتی۔ ایمرجنسی فنڈ وہ دیوار ہے جو ایک جھٹکے کو بربادی بننے سے روکتی ہے۔",
    },
    body: {
      en: [
        "Think: you wisely put some money into shares. Everything was going fine when suddenly you lost your job, or someone at home fell ill and you urgently needed Rs 200,000.",
        "Now you have two options: sell the shares — even if the market is down at that moment and you are at a loss — or borrow from someone, perhaps on a credit card, whose interest you saw in the first lesson. Both roads are expensive.",
        "An emergency fund exists for exactly this day: an amount equal to 3 to 6 months of household expenses, kept somewhere safe and instantly accessible — a savings account or a money market fund. This money is not for 'growing'; it is for 'protecting'.",
        "How much should it be? Multiply your monthly essential expenses (rent, groceries, bills, fees) by 3 — that is the minimum. If your income comes from a single source or your work is unstable, keep 6 months of expenses.",
        "The common mistake is that people treat the emergency fund as 'idle money' and invest that too. Remember: this fund's job is not profit, it is sleep. The day trouble arrives, this fund saves you from making panicked, wrong decisions.",
        "Always keep this order: first complete the emergency fund, then finish expensive debt like credit cards, and only then invest. This order sounds boring — but everything that protects you from ruin is boring.",
      ],
      roman_urdu: [
        "Sochain: aap ne bari samajhdari se kuch paisa shares mein lagaya. Sab theek chal raha tha ke achanak nokri chali gayi, ya ghar mein kisi ki tabiyat kharab ho gayi aur fori Rs 2 lakh chahiye.",
        "Ab aap ke paas do raste hain: shares bech dein — chahe bazaar us waqt gira hua ho aur aap nuqsan mein hon — ya kisi se qarz mangein, shayad credit card ka, jis ka sood aap pehle lesson mein dekh chuke hain. Dono raste mehenge hain.",
        "Emergency fund isi din ke liye hota hai: 3 se 6 mahine ke ghar ke kharch ke barabar rakam, aisi jagah jahan wo mehfooz ho aur fori mil jaye — savings account ya money market fund. Ye paisa 'barhane' ke liye nahi, 'bachane' ke liye hai.",
        "Kitna hona chahiye? Apne mahine ke lazmi kharch (kiraya, rashan, bill, fees) ko 3 se guna karein — ye kam se kam had hai. Agar aap ki aamdani aik hi zariye se hai ya kaam ghair mustaqil hai, to 6 mahine ka kharch rakhein.",
        "Aam ghalti ye hai ke log emergency fund ko 'bekar para paisa' samajhte hain aur usay bhi invest kar dete hain. Yaad rakhein: is fund ka kaam munafa nahi, neend hai. Jis din museebat aye, ye fund aap ko ghabrahat mein ghalat faislay karne se bachata hai.",
        "Tartib hamesha ye rakhein: pehle emergency fund mukammal, phir credit card jaisa mehnga qarz khatam, us ke baad investment. Ye tartib boring lagti hai — lekin barbaadi se bachane wali har cheez boring hi hoti hai.",
      ],
      urdu: [
        "سوچیں: آپ نے بڑی سمجھداری سے کچھ پیسہ شیئرز میں لگایا۔ سب ٹھیک چل رہا تھا کہ اچانک نوکری چلی گئی، یا گھر میں کسی کی طبیعت خراب ہو گئی اور فوری دو لاکھ روپے چاہیے۔",
        "اب آپ کے پاس دو راستے ہیں: شیئرز بیچ دیں — چاہے بازار اس وقت گرا ہوا ہو اور آپ نقصان میں ہوں — یا کسی سے قرض مانگیں، شاید کریڈٹ کارڈ کا، جس کا سود آپ پہلے سبق میں دیکھ چکے ہیں۔ دونوں راستے مہنگے ہیں۔",
        "ایمرجنسی فنڈ اسی دن کے لیے ہوتا ہے: ۳ سے ۶ مہینے کے گھر کے خرچ کے برابر رقم، ایسی جگہ جہاں وہ محفوظ ہو اور فوری مل جائے — سیونگز اکاؤنٹ یا منی مارکیٹ فنڈ۔ یہ پیسہ 'بڑھانے' کے لیے نہیں، 'بچانے' کے لیے ہے۔",
        "کتنا ہونا چاہیے؟ اپنے مہینے کے لازمی خرچ (کرایہ، راشن، بل، فیس) کو ۳ سے ضرب دیں — یہ کم سے کم حد ہے۔ اگر آپ کی آمدنی ایک ہی ذریعے سے ہے یا کام غیر مستحکم ہے، تو ۶ مہینے کا خرچ رکھیں۔",
        "عام غلطی یہ ہے کہ لوگ ایمرجنسی فنڈ کو 'بیکار پڑا پیسہ' سمجھتے ہیں اور اسے بھی سرمایہ کاری میں لگا دیتے ہیں۔ یاد رکھیں: اس فنڈ کا کام منافع نہیں، نیند ہے۔ جس دن مصیبت آئے، یہ فنڈ آپ کو گھبراہٹ میں غلط فیصلے کرنے سے بچاتا ہے۔",
        "ترتیب ہمیشہ یہ رکھیں: پہلے ایمرجنسی فنڈ مکمل، پھر کریڈٹ کارڈ جیسا مہنگا قرض ختم، اس کے بعد سرمایہ کاری۔ یہ ترتیب بورنگ لگتی ہے — لیکن بربادی سے بچانے والی ہر چیز بورنگ ہی ہوتی ہے۔",
      ],
    },
    psxNote: {
      en: "PSX's biggest losses come not from the 'wrong stock' but from 'being forced to sell at the wrong time'. With an emergency fund, you don't have to sell when the market falls — and often that very patience later becomes the biggest profit.",
      roman_urdu:
        "PSX ka sab se bara nuqsan 'ghalat stock' se nahi, 'ghalat waqt par bechne par majboor honay' se hota hai. Emergency fund ho to bazaar girne par aap ko bechna nahi parta — aur aksar wohi sabr baad mein sab se bara munafa ban jata hai.",
      urdu: "پی ایس ایکس کا سب سے بڑا نقصان 'غلط اسٹاک' سے نہیں، 'غلط وقت پر بیچنے پر مجبور ہونے' سے ہوتا ہے۔ ایمرجنسی فنڈ ہو تو بازار گرنے پر آپ کو بیچنا نہیں پڑتا — اور اکثر وہی صبر بعد میں سب سے بڑا منافع بن جاتا ہے۔",
    },
  },
  {
    slug: "diversification",
    title: {
      en: "Don't Put All Your Eggs in One Basket",
      roman_urdu: "Saare Anday Aik Tokri Mein Nahi",
      urdu: "سارے انڈے ایک ٹوکری میں نہیں",
    },
    minutes: 3,
    summary: {
      en: "Grandmother's saying is actually the world's greatest investment strategy: if the one basket falls, everything is finished. With many baskets, the others carry the loss of one.",
      roman_urdu:
        "Dadi amma ki kahawat asal mein duniya ki sab se bari investment strategy hai: aik tokri giri to sab khatam. Kayi tokriyan hon to aik ka nuqsan baaki sambhal lete hain.",
      urdu: "دادی اماں کی کہاوت اصل میں دنیا کی سب سے بڑی سرمایہ کاری حکمتِ عملی ہے: ایک ٹوکری گری تو سب ختم۔ کئی ٹوکریاں ہوں تو ایک کا نقصان باقی سنبھال لیتے ہیں۔",
    },
    body: {
      en: [
        "You must have heard: 'Don't put all your eggs in one basket.' If the basket falls, all the eggs break. But if the eggs are in three baskets, one falling basket loses only a portion — breakfast still gets made.",
        "In investing this is called diversification: not putting your money into a single stock, a single sector, or a single thing. Suppose you put all your money into one cement stock, and that very year a harsh policy hits the cement industry — your whole portfolio was shaken by one headline.",
        "But if the money is spread across banking, cement, oil, technology and fertilizer — different sectors — one sector's bad news doesn't sink the rest. Some will fall, some will rise; overall, the journey stays smooth.",
        "Diversification does not mean buying 40 stocks whose names you can't even remember. That is called 'diworsification' — spread so thin that nothing benefits you. For an ordinary investor, 8–15 well-understood companies from different sectors are enough.",
        "Also remember: diversification does not eliminate loss. When the whole market falls (like in 2008 or 2020), almost everything falls. This strategy protects you from the 'one company sinking' risk, not from whole-market risk — that takes time and patience.",
        "One more angle: diversification doesn't only happen inside stocks. Some money in a bank/fund, some in stocks, and the emergency fund separate — these are baskets too. The longer the row of baskets, the less sleep you sacrifice.",
      ],
      roman_urdu: [
        "Aap ne suna hoga: 'Saare anday aik tokri mein mat rakho.' Agar tokri gir gayi to saare anday toot gaye. Lekin agar anday teen tokriyon mein hon, to aik tokri girne se sirf aik hissa jayega — naashta phir bhi ban jayega.",
        "Investing mein isay diversification kehte hain: apna paisa aik hi stock, aik hi sector ya aik hi cheez mein na lagana. Faraz karein aap ne saara paisa sirf cement ke aik stock mein lagaya, aur usi saal cement ki industry par koi sakht policy aa gayi — aap ka poora portfolio aik khabar se hil gaya.",
        "Lekin agar paisa bank, cement, oil, technology aur fertilizer — mukhtalif sectors mein banta hua ho, to aik sector ki buri khabar baaki ko nahi duboti. Kuch girenge, kuch charhenge; majmoi tor par safar hamwar rehta hai.",
        "Diversification ka matlab ye nahi ke 40 stocks khareed liye jayen jin ke naam bhi yaad na hon. Usay 'diworsification' kehte hain — itna phaila hua ke kisi cheez ka fayda hi nahi. Aam investor ke liye 8–15 achhi tarah samjhi hui companies, mukhtalif sectors se, kaafi hoti hain.",
        "Ye bhi yaad rakhein: diversification nuqsan khatam nahi karta. Jab poora bazaar girta hai (jaise 2008 ya 2020 mein), taqreeban sab girta hai. Ye strategy 'aik company ke dubne' wale risk se bachati hai, poore bazaar ke risk se nahi — us ke liye waqt aur sabr chahiye.",
        "Aik aur pehlu: diversification sirf stocks ke andar nahi hoti. Kuch paisa bank/fund mein, kuch stocks mein, aur emergency fund alag — ye bhi tokriyan hi hain. Jitni bari tokriyon ki qataar, utni kam neend ki qurbani.",
      ],
      urdu: [
        "آپ نے سنا ہوگا: 'سارے انڈے ایک ٹوکری میں مت رکھو۔' اگر ٹوکری گر گئی تو سارے انڈے ٹوٹ گئے۔ لیکن اگر انڈے تین ٹوکریوں میں ہوں، تو ایک ٹوکری گرنے سے صرف ایک حصہ جائے گا — ناشتہ پھر بھی بن جائے گا۔",
        "سرمایہ کاری میں اسے ڈائیورسیفیکیشن کہتے ہیں: اپنا پیسہ ایک ہی اسٹاک، ایک ہی سیکٹر یا ایک ہی چیز میں نہ لگانا۔ فرض کریں آپ نے سارا پیسہ صرف سیمنٹ کے ایک اسٹاک میں لگایا، اور اسی سال سیمنٹ کی صنعت پر کوئی سخت پالیسی آ گئی — آپ کا پورا پورٹ فولیو ایک خبر سے ہل گیا۔",
        "لیکن اگر پیسہ بینک، سیمنٹ، تیل، ٹیکنالوجی اور کھاد — مختلف سیکٹرز میں بٹا ہوا ہو، تو ایک سیکٹر کی بری خبر باقی کو نہیں ڈبوتی۔ کچھ گریں گے، کچھ چڑھیں گے؛ مجموعی طور پر سفر ہموار رہتا ہے۔",
        "ڈائیورسیفیکیشن کا مطلب یہ نہیں کہ ۴۰ اسٹاک خرید لیے جائیں جن کے نام بھی یاد نہ ہوں۔ اسے 'ڈائی ورسیفیکیشن' کہتے ہیں — اتنا پھیلا ہوا کہ کسی چیز کا فائدہ ہی نہیں۔ عام سرمایہ کار کے لیے ۸ تا ۱۵ اچھی طرح سمجھی ہوئی کمپنیاں، مختلف سیکٹرز سے، کافی ہوتی ہیں۔",
        "یہ بھی یاد رکھیں: ڈائیورسیفیکیشن نقصان ختم نہیں کرتا۔ جب پورا بازار گرتا ہے (جیسے ۲۰۰۸ یا ۲۰۲۰ میں)، تقریباً سب گرتا ہے۔ یہ حکمتِ عملی 'ایک کمپنی کے ڈوبنے' والے رسک سے بچاتی ہے، پورے بازار کے رسک سے نہیں — اس کے لیے وقت اور صبر چاہیے۔",
        "ایک اور پہلو: ڈائیورسیفیکیشن صرف اسٹاکس کے اندر نہیں ہوتی۔ کچھ پیسہ بینک/فنڈ میں، کچھ اسٹاکس میں، اور ایمرجنسی فنڈ الگ — یہ بھی ٹوکریاں ہی ہیں۔ جتنی بڑی ٹوکریوں کی قطار، اتنی کم نیند کی قربانی۔",
      ],
    },
    psxNote: {
      en: "This mistake is common on PSX: putting your entire money into one 'small' stock because someone gave a tip. Keep a rule — no more than 10% of your total portfolio in a single stock. When you view a stock's verdict on Latent, also see how much space it is taking in your portfolio.",
      roman_urdu:
        "PSX mein ye ghalti aam hai: kisi aik 'chhote' stock mein poora paisa laga dena kyun ke kisi ne tip di thi. Qaida rakhein — aik stock mein kul portfolio ka 10% se zyada nahi. Latent par kisi stock ka verdict dekhte waqt ye bhi dekhein ke wo aap ke portfolio mein kitni jagah le raha hai.",
      urdu: "پی ایس ایکس میں یہ غلطی عام ہے: کسی ایک 'چھوٹے' اسٹاک میں پورا پیسہ لگا دینا کیونکہ کسی نے ٹپ دی تھی۔ قاعدہ رکھیں — ایک اسٹاک میں کل پورٹ فولیو کا ۱۰ فیصد سے زیادہ نہیں۔ لیٹنٹ پر کسی اسٹاک کا ورڈکٹ دیکھتے وقت یہ بھی دیکھیں کہ وہ آپ کے پورٹ فولیو میں کتنی جگہ لے رہا ہے۔",
    },
  },
  {
    slug: "opportunity-cost",
    title: {
      en: "Opportunity Cost — What You Can't See",
      roman_urdu: "Opportunity Cost — Jo Nazar Nahi Aata",
      urdu: "موقع کی قیمت — جو نظر نہیں آتا",
    },
    minutes: 3,
    summary: {
      en: "Behind every 'yes' hide several 'no's. The money, time or attention you put in one place cannot go to another — that is the hidden cost.",
      roman_urdu:
        "Har 'haan' ke peeche kayi 'naa' chhupi hoti hain. Jo paisa, waqt ya tawajju aap ne aik jagah lagayi, wo dusri jagah nahi lag sakti — yehi chhupa hua kharcha hai.",
      urdu: "ہر 'ہاں' کے پیچھے کئی 'نہ' چھپی ہوتی ہیں۔ جو پیسہ، وقت یا توجہ آپ نے ایک جگہ لگائی، وہ دوسری جگہ نہیں لگ سکتی — یہی چھپا ہوا خرچہ ہے۔",
    },
    body: {
      en: [
        "You have Rs 50,000 and two wishes: a new mobile, or putting that money somewhere to grow. You bought the mobile — nothing wrong with that. But the real price of this decision is not just Rs 50,000; it is also the profit this money could have made in the coming years. That 'lost profit' is the opportunity cost.",
        "This concept is not only about money. The two hours you spent on one task cannot be spent on another. The year you spent in one job cannot be spent on another path. Every choice is a sacrifice — the only question is whether the sacrifice was made thoughtfully or blindly.",
        "In investing, its most common form is 'stuck money': a stock has stayed in the same place for three years, but you don't sell it because 'I'll sell when it comes back to my price'. What could that money have become in a good company during those three years? That difference is your opportunity cost — which appears on no statement.",
        "That is why sensible investors ask every position the same question from time to time: 'If I had this money in cash today, would I put it into this same stock again?' If the answer is 'no', then holding it is also a decision — and often an expensive one.",
        "But the reverse side also exists: chasing every new shiny tip also carries an opportunity cost — selling an old, good position to buy a new unknown thing, paying costs (brokerage, tax) every time. Patience has a price, and so does running.",
        "Final word: the purpose of opportunity cost is not regret, it is clarity. When you know the hidden price of every decision, your decisions start improving — in money, and in life.",
      ],
      roman_urdu: [
        "Aap ke paas Rs 50,000 hain aur do khwahishen: naya mobile, ya wo paisa kahin laga kar barhana. Aap ne mobile le lia — koi burai nahi. Lekin is faislay ki asal qeemat sirf Rs 50,000 nahi; wo munafa bhi hai jo ye paisa aane wale saalon mein bana sakta tha. Wo 'khoya hua munafa' hi opportunity cost hai.",
        "Ye concept sirf paisay ka nahi. Jo do ghante aap ne aik kaam mein lagaye, wo kisi aur kaam mein nahi lag sakte. Jo saal aap ne aik nokri mein guzara, wo kisi aur rastay par nahi guzar sakta. Har intekhab aik qurbani hai — sawal sirf ye hai ke qurbani soch kar di gayi ya andhi.",
        "Investing mein is ki sab se aam shakal 'phansa hua paisa' hai: aik stock teen saal se wahin ka wahin hai, lekin aap usay is liye nahi bechte ke 'apni qeemat par wapas aye to bechun ga'. In teen saalon mein wo paisa kisi achhi company mein hota to kya ban chuka hota? Wo farq aap ki opportunity cost hai — jo kisi statement mein nazar nahi aati.",
        "Isi liye samajhdar investors har position se waqtan fawaqtan aik hi sawal poochte hain: 'Agar aaj mere paas ye paisa cash hota, to kya main isay phir isi stock mein lagata?' Jawab 'nahi' hai to phir usay rakhna bhi aik faisla hai — aur aksar mehnga faisla.",
        "Lekin is ka ulta pehlu bhi hai: har nayi chamakti tip ke peeche bhagna bhi opportunity cost rakhta hai — purani achhi position bech kar nayi anjani cheez lena, har dafa kharcha (brokerage, tax) de kar. Sabr ki bhi qeemat hoti hai, aur bhagne ki bhi.",
        "Aakhri baat: opportunity cost ka maqsad pachtawa nahi, wazahat hai. Jab aap ko maloom ho ke har faislay ki chhupi qeemat kya hai, to faislay behtar honay lagte hain — paisay mein bhi, zindagi mein bhi.",
      ],
      urdu: [
        "آپ کے پاس پچاس ہزار روپے ہیں اور دو خواہشیں: نیا موبائل، یا وہ پیسہ کہیں لگا کر بڑھانا۔ آپ نے موبائل لے لیا — کوئی برائی نہیں۔ لیکن اس فیصلے کی اصل قیمت صرف پچاس ہزار نہیں؛ وہ منافع بھی ہے جو یہ پیسہ آنے والے سالوں میں بنا سکتا تھا۔ وہ 'کھویا ہوا منافع' ہی آپرچیونٹی کاسٹ ہے۔",
        "یہ تصور صرف پیسے کا نہیں۔ جو دو گھنٹے آپ نے ایک کام میں لگائے، وہ کسی اور کام میں نہیں لگ سکتے۔ جو سال آپ نے ایک نوکری میں گزارا، وہ کسی اور راستے پر نہیں گزر سکتا۔ ہر انتخاب ایک قربانی ہے — سوال صرف یہ ہے کہ قربانی سوچ کر دی گئی یا اندھی۔",
        "سرمایہ کاری میں اس کی سب سے عام شکل 'پھنسا ہوا پیسہ' ہے: ایک اسٹاک تین سال سے وہیں کا وہیں ہے، لیکن آپ اسے اس لیے نہیں بیچتے کہ 'اپنی قیمت پر واپس آئے تو بیچوں گا'۔ ان تین سالوں میں وہ پیسہ کسی اچھی کمپنی میں ہوتا تو کیا بن چکا ہوتا؟ وہ فرق آپ کی آپرچیونٹی کاسٹ ہے — جو کسی اسٹیٹمنٹ میں نظر نہیں آتی۔",
        "اسی لیے سمجھدار سرمایہ کار ہر پوزیشن سے وقتاً فوقتاً ایک ہی سوال پوچھتے ہیں: 'اگر آج میرے پاس یہ پیسہ کیش ہوتا، تو کیا میں اسے پھر اسی اسٹاک میں لگاتا؟' جواب 'نہیں' ہے تو پھر اسے رکھنا بھی ایک فیصلہ ہے — اور اکثر مہنگا فیصلہ۔",
        "لیکن اس کا الٹا پہلو بھی ہے: ہر نئی چمکتی ٹپ کے پیچھے بھاگنا بھی آپرچیونٹی کاسٹ رکھتا ہے — پرانی اچھی پوزیشن بیچ کر نئی انجان چیز لینا، ہر دفعہ خرچہ (بروکریج، ٹیکس) دے کر۔ صبر کی بھی قیمت ہوتی ہے، اور بھاگنے کی بھی۔",
        "آخری بات: آپرچیونٹی کاسٹ کا مقصد پچھتاوا نہیں، وضاحت ہے۔ جب آپ کو معلوم ہو کہ ہر فیصلے کی چھپی قیمت کیا ہے، تو فیصلے بہتر ہونے لگتے ہیں — پیسے میں بھی، زندگی میں بھی۔",
      ],
    },
    psxNote: {
      en: "On PSX, test every holding once a year with this question: 'If I had cash today, would I buy this same stock again?' Latent's AI Verdicts exist to give the data-based answer to this question — look at the combined direction of the models, then make your own decision.",
      roman_urdu:
        "PSX mein apni har holding ko saal mein aik dafa isi sawal se parakhein: 'Aaj cash hota to kya main yehi stock dobara khareedta?' Latent ke AI Verdicts isi sawal ka data-wala jawab dene ke liye hain — models ka majmoi rujhan dekhein, phir apna faisla khud karein.",
      urdu: "پی ایس ایکس میں اپنی ہر ہولڈنگ کو سال میں ایک دفعہ اسی سوال سے پرکھیں: 'آج کیش ہوتا تو کیا میں یہی اسٹاک دوبارہ خریدتا؟' لیٹنٹ کے اے آئی ورڈکٹس اسی سوال کا ڈیٹا والا جواب دینے کے لیے ہیں — ماڈلز کا مجموعی رجحان دیکھیں، پھر اپنا فیصلہ خود کریں۔",
    },
  },
];

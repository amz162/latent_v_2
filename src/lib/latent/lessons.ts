/**
 * Task 152 — Seekhna (Learn) lessons.
 *
 * Short, layman-tone explainers in Roman Urdu. Har lesson roz-marra ki
 * zindagi ki misaal se shuru hota hai aur aakhir mein finance ka concept
 * khulta hai — bilkul waisay jaisay hamare faceless channel ki videos
 * karti hain. `psxNote` har concept ko PSX investing se jodta hai.
 * Video versions jald aa rahe hain; filhal ye text lessons hain.
 */

export type Lesson = {
  slug: string;
  title: string;
  minutes: number;
  summary: string;
  body: string[];
  psxNote: string;
};

export const LESSONS: Lesson[] = [
  {
    slug: "minimum-payment-trap",
    title: "Minimum Payment ka Jaal",
    minutes: 3,
    summary:
      "Credit card ka bill aya aur aap ne sirf 'minimum payment' bhar di — baaki mehsoos bhi nahi hua. Yehi chhoti si aasani saalon ka qarz ban jati hai.",
    body: [
      "Faraz karein aap ne credit card se Rs 100,000 ki shopping ki. Mahine ke aakhir mein bill aya, aur us par bare bare alfaaz mein likha tha: 'Minimum Payment: sirf Rs 5,000'. Aap khush ho gaye — itni bari shopping, aur abhi sirf paanch hazaar dene hain!",
      "Aap ne Rs 5,000 bhar diye. Agle mahine phir bill aya — is dafa baaki Rs 95,000 ke saath kuch aur rakam bhi jur gayi. Aap ne phir minimum bhar dia. Ye silsila chalta raha, aur har mahine bill kam honay ke bajaye taqreeban waisa hi raha.",
      "Asal mein hua ye: minimum payment asal qarz ka bohat chhota hissa hoti hai. Baaki rakam par bank har mahine sood (interest) lagata hai — credit card ka sood aam tor par saal ka 35–42% hota hai, jo Pakistan ke kisi bhi aam qarz se zyada hai.",
      "Hisab laga kar dekhein: Rs 100,000 ke qarz par sirf minimum bharte rahen to aap ko ye qarz utarne mein kai saal lag sakte hain, aur aakhir mein aap asal rakam se dugni ke qareeb ada kar chuke honge. Jo cheez Rs 100,000 ki thi, wo Rs 180,000–200,000 ki par gayi.",
      "Bank aap ko minimum payment is liye pesh karta hai taake aap 'default' na karein, lekin qarz lamba khinchay — kyun ke jitna lamba qarz, utna zyada sood, aur sood hi bank ki kamai hai. Minimum payment aap ki sahulat nahi, bank ki dukaan hai.",
      "Qaida simple hai: credit card ko debit card samajh kar istemal karein — utna hi kharch karein jitna aap usi mahine poora bhar sakte hain. Aur agar qarz parh gaya hai to minimum se hamesha zyada bharein; har extra rupiya seedha asal qarz kam karta hai aur sood ka pahar chhota hota hai.",
    ],
    psxNote:
      "PSX se pehla sabak: jis ke paas credit card ka qarz ho, usay pehle wo utarna chahiye. 40% sood ke muqable mein koi stock ya fund aap ko yaqeeni 40% munafa nahi de sakta — qarz utarna hi sab se behtareen 'investment' hai.",
  },
  {
    slug: "compound-interest",
    title: "Compound Interest — Waqt ka Jadu",
    minutes: 3,
    summary:
      "Aik chhota sa beej saalon mein darakht banta hai. Paisa bhi aisa hi hai — munafa par munafa milta rahe to waqt aap ka sab se bara dost ban jata hai.",
    body: [
      "Do doston ki kahani hai. Ali ne 25 saal ki umar mein har mahine Rs 10,000 bachana shuru kia. Bilal ne kaha, 'abhi umar pari hai', aur us ne yehi kaam 35 saal ki umar se shuru kia — lekin dugni rakam, Rs 20,000 mahina.",
      "Dono ko farz karein har saal ausatan 12% munafa milta raha. 60 saal ki umar par kis ke paas zyada hoga? Bilal ne kul zyada paisa jama kia tha — lekin jeeta Ali. Kyun ke Ali ke paise ko zyada waqt mila, aur waqt hi is khel ka asal khiladi hai.",
      "Is ki wajah compound interest hai: pehle saal aap ke asal paise par munafa milta hai, dusre saal asal + pehle munafe par, teesre saal asal + do saalon ke munafe par. Barf ka gola pahar se ludhakta hua bara hota jata hai — bilkul waisa hi.",
      "Aik asaan hisab: Rs 100,000 agar 12% saalana se barhe, to 10 saal mein taqreeban Rs 311,000, 20 saal mein Rs 965,000 aur 30 saal mein taqreeban Rs 30 lakh ho jata hai. Gaur karein — aakhir ke 10 saalon mein izafa pehle 20 saalon se zyada hai. Yehi 'jadu' hai, lekin ye jadu sirf sabr walon ke liye kaam karta hai.",
      "Isi liye kehte hain ke investing mein sab se ahem cheez 'kitna lagaya' nahi, 'kab shuru kia' hai. Der se shuru karne wala dugna laga kar bhi peeche reh jata hai.",
      "Lekin aik shart hai: munafe ko beech mein nikal kar kharch kar dia to gola chhota reh jayega. Compounding unhi ke liye kaam karti hai jo munafe ko dobara laga kar bhool jate hain — saalon ke liye.",
    ],
    psxNote:
      "PSX mein compounding ka sab se saaf rasta dividend hai: achhi companies ka dividend nikalne ke bajaye unhi shares mein dobara laga dein (reinvest). Das saal ki ye aadat aksar das saal ki 'tip hunting' se zyada bana deti hai.",
  },
  {
    slug: "inflation",
    title: "Mehengai — Chhupa Hua Chor",
    minutes: 3,
    summary:
      "Aap ke paise almari mein mehfooz pare hain — koi chura nahi raha. Phir bhi har saal un se khareedi ja sakne wali cheezein kam hoti ja rahi hain. Chor kon hai?",
    body: [
      "2015 mein jo roti Rs 10 ki thi, aaj wo Rs 25–30 ki hai. Jo petrol Rs 70 ka liter tha, wo Rs 300 ke qareeb gaya. Aap ke dada ke zamane mein poora ghar mahine ke Rs 5,000 mein chal jata tha — aaj utne mein aik haftay ka rashan mushkil hai.",
      "Ye hai mehengai (inflation): waqt ke saath paisay ki khareedne ki taqat kam hoti jana. Chor koi shakhs nahi — ye system ka woh hissa hai jo khamoshi se har saal aap ki bachat ka aik tukra kha jata hai.",
      "Faraz karein aap ne Rs 10 lakh almari ya current account mein rakhe. Agar mehengai 10% saalana ho, to aik saal baad aap ke 10 lakh sirf utna khareed payenge jitna aaj Rs 9 lakh khareed sakta hai. Dusre saal aur kam. Paisa ginne mein poora hai, taqat mein ghata ja raha hai.",
      "Isi liye 'paisa bachana' aur 'paisa barhana' do alag cheezein hain. Sirf bachana matlab mehengai se haar manna — ahista ahista. Bank ka savings account agar 8% de raha hai aur mehengai 12% hai, to aap ka paisa asal mein har saal 4% kam ho raha hai, barh nahi raha.",
      "Duniya bhar mein log isiliye invest karte hain — lalach mein nahi, majboori mein. Maqsad ameer hona baad mein hai; pehla maqsad ye hai ke aap ki mehnat ki kamai ki taqat waqt ke saath zinda rahe.",
      "Lekin is ka ye matlab nahi ke har chamakti cheez mein paisa daal dein. Mehengai se larne ka sahi tareeqa wohi hai jo samajh kar, sabr se, aur apni risk ki had mein reh kar kia jaye — is series ke baaki lessons isi liye hain.",
    ],
    psxNote:
      "Lambi muddat mein PSX ki bari companies (KSE-100) ne mehengai ko aksar peeche chora hai, lekin har saal nahi — kuch saal bazaar mehengai se peeche bhi rehta hai. Is liye stock market ka paisa wo ho jo 3–5 saal tak aap ko zaroorat nahi, kal ki fees wala nahi.",
  },
  {
    slug: "emergency-fund",
    title: "Emergency Fund — Pehle Ye, Phir Investment",
    minutes: 3,
    summary:
      "Gaari kharab, nokri khatre mein, ya ghar mein achanak ilaaj ka kharcha — zindagi warning nahi deti. Emergency fund wo deewar hai jo aik jhatke ko barbaadi banne se rokti hai.",
    body: [
      "Sochain: aap ne bari samajhdari se kuch paisa shares mein lagaya. Sab theek chal raha tha ke achanak nokri chali gayi, ya ghar mein kisi ki tabiyat kharab ho gayi aur fori Rs 2 lakh chahiye.",
      "Ab aap ke paas do raste hain: shares bech dein — chahe bazaar us waqt gira hua ho aur aap nuqsan mein hon — ya kisi se qarz mangein, shayad credit card ka, jis ka sood aap pehle lesson mein dekh chuke hain. Dono raste mehenge hain.",
      "Emergency fund isi din ke liye hota hai: 3 se 6 mahine ke ghar ke kharch ke barabar rakam, aisi jagah jahan wo mehfooz ho aur fori mil jaye — savings account ya money market fund. Ye paisa 'barhane' ke liye nahi, 'bachane' ke liye hai.",
      "Kitna hona chahiye? Apne mahine ke lazmi kharch (kiraya, rashan, bill, fees) ko 3 se guna karein — ye kam se kam had hai. Agar aap ki aamdani aik hi zariye se hai ya kaam ghair mustaqil hai, to 6 mahine ka kharch rakhein.",
      "Aam ghalti ye hai ke log emergency fund ko 'bekar para paisa' samajhte hain aur usay bhi invest kar dete hain. Yaad rakhein: is fund ka kaam munafa nahi, neend hai. Jis din museebat aye, ye fund aap ko ghabrahat mein ghalat faislay karne se bachata hai.",
      "Tartib hamesha ye rakhein: pehle emergency fund mukammal, phir credit card jaisa mehnga qarz khatam, us ke baad investment. Ye tartib boring lagti hai — lekin barbaadi se bachane wali har cheez boring hi hoti hai.",
    ],
    psxNote:
      "PSX ka sab se bara nuqsan 'ghalat stock' se nahi, 'ghalat waqt par bechne par majboor honay' se hota hai. Emergency fund ho to bazaar girne par aap ko bechna nahi parta — aur aksar wohi sabr baad mein sab se bara munafa ban jata hai.",
  },
  {
    slug: "diversification",
    title: "Saare Anday Aik Tokri Mein Nahi",
    minutes: 3,
    summary:
      "Dadi amma ki kahawat asal mein duniya ki sab se bari investment strategy hai: aik tokri giri to sab khatam. Kayi tokriyan hon to aik ka nuqsan baaki sambhal lete hain.",
    body: [
      "Aap ne suna hoga: 'Saare anday aik tokri mein mat rakho.' Agar tokri gir gayi to saare anday toot gaye. Lekin agar anday teen tokriyon mein hon, to aik tokri girne se sirf aik hissa jayega — naashta phir bhi ban jayega.",
      "Investing mein isay diversification kehte hain: apna paisa aik hi stock, aik hi sector ya aik hi cheez mein na lagana. Faraz karein aap ne saara paisa sirf cement ke aik stock mein lagaya, aur usi saal cement ki industry par koi sakht policy aa gayi — aap ka poora portfolio aik khabar se hil gaya.",
      "Lekin agar paisa bank, cement, oil, technology aur fertilizer — mukhtalif sectors mein banta hua ho, to aik sector ki buri khabar baaki ko nahi duboti. Kuch girenge, kuch charhenge; majmoi tor par safar hamwar rehta hai.",
      "Diversification ka matlab ye nahi ke 40 stocks khareed liye jayen jin ke naam bhi yaad na hon. Usay 'diworsification' kehte hain — itna phaila hua ke kisi cheez ka fayda hi nahi. Aam investor ke liye 8–15 achhi tarah samjhi hui companies, mukhtalif sectors se, kaafi hoti hain.",
      "Ye bhi yaad rakhein: diversification nuqsan khatam nahi karta. Jab poora bazaar girta hai (jaise 2008 ya 2020 mein), taqreeban sab girta hai. Ye strategy 'aik company ke dubne' wale risk se bachati hai, poore bazaar ke risk se nahi — us ke liye waqt aur sabr chahiye.",
      "Aik aur pehlu: diversification sirf stocks ke andar nahi hoti. Kuch paisa bank/fund mein, kuch stocks mein, aur emergency fund alag — ye bhi tokriyan hi hain. Jitni bari tokriyon ki qataar, utni kam neend ki qurbani.",
    ],
    psxNote:
      "PSX mein ye ghalti aam hai: kisi aik 'chhote' stock mein poora paisa laga dena kyun ke kisi ne tip di thi. Qaida rakhein — aik stock mein kul portfolio ka 10% se zyada nahi. Latent par kisi stock ka verdict dekhte waqt ye bhi dekhein ke wo aap ke portfolio mein kitni jagah le raha hai.",
  },
  {
    slug: "opportunity-cost",
    title: "Opportunity Cost — Jo Nazar Nahi Aata",
    minutes: 3,
    summary:
      "Har 'haan' ke peeche kayi 'naa' chhupi hoti hain. Jo paisa, waqt ya tawajju aap ne aik jagah lagayi, wo dusri jagah nahi lag sakti — yehi chhupa hua kharcha hai.",
    body: [
      "Aap ke paas Rs 50,000 hain aur do khwahishen: naya mobile, ya wo paisa kahin laga kar barhana. Aap ne mobile le lia — koi burai nahi. Lekin is faislay ki asal qeemat sirf Rs 50,000 nahi; wo munafa bhi hai jo ye paisa aane wale saalon mein bana sakta tha. Wo 'khoya hua munafa' hi opportunity cost hai.",
      "Ye concept sirf paisay ka nahi. Jo do ghante aap ne aik kaam mein lagaye, wo kisi aur kaam mein nahi lag sakte. Jo saal aap ne aik nokri mein guzara, wo kisi aur rastay par nahi guzar sakta. Har intekhab aik qurbani hai — sawal sirf ye hai ke qurbani soch kar di gayi ya andhi.",
      "Investing mein is ki sab se aam shakal 'phansa hua paisa' hai: aik stock teen saal se wahin ka wahin hai, lekin aap usay is liye nahi bechte ke 'apni qeemat par wapas aye to bechun ga'. In teen saalon mein wo paisa kisi achhi company mein hota to kya ban chuka hota? Wo farq aap ki opportunity cost hai — jo kisi statement mein nazar nahi aati.",
      "Isi liye samajhdar investors har position se waqtan fawaqtan aik hi sawal poochte hain: 'Agar aaj mere paas ye paisa cash hota, to kya main isay phir isi stock mein lagata?' Jawab 'nahi' hai to phir usay rakhna bhi aik faisla hai — aur aksar mehnga faisla.",
      "Lekin is ka ulta pehlu bhi hai: har nayi chamakti tip ke peeche bhagna bhi opportunity cost rakhta hai — purani achhi position bech kar nayi anjani cheez lena, har dafa kharcha (brokerage, tax) de kar. Sabr ki bhi qeemat hoti hai, aur bhagne ki bhi.",
      "Aakhri baat: opportunity cost ka maqsad pachtawa nahi, wazahat hai. Jab aap ko maloom ho ke har faislay ki chhupi qeemat kya hai, to faislay behtar honay lagte hain — paisay mein bhi, zindagi mein bhi.",
    ],
    psxNote:
      "PSX mein apni har holding ko saal mein aik dafa isi sawal se parakhein: 'Aaj cash hota to kya main yehi stock dobara khareedta?' Latent ke AI Verdicts isi sawal ka data-wala jawab dene ke liye hain — models ka majmoi rujhan dekhein, phir apna faisla khud karein.",
  },
];

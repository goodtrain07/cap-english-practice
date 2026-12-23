/**
 * ============================================================================
 * 國中會考英文刷題網站 — 離線展示用範例題庫（demo_data.js）
 * ============================================================================
 * 當 app.js 尚未填入 GAS_API_URL（或連線失敗切換離線模式）時，
 * 前端將自動載入本檔案內的範例題庫，內含英聽、文法、閱讀各 2 題（組），
 * 方便直接雙擊 index.html 或使用 Live Server 完整測試所有功能。
 */

window.DEMO_PACKS = [
  // --------------------------------------------------------------------------
  // 範例題庫 1：英聽（Listening）
  // --------------------------------------------------------------------------
  {
    packId: 'cap_listening_demo_01',
    fileName: 'listening_demo_01.json',
    title: '會考英聽模擬第 1 回（範例）',
    category: 'listening',
    difficulty: 'standard',
    updatedAt: '2026-12-23T10:00:00Z',
    items: [
      {
        id: 'L001',
        type: 'listening',
        subType: 'dialogue',
        tags: ['轉折詞', '時間推算'],
        script: [
          { speaker: 'M', text: 'Are we still meeting at six?' },
          { speaker: 'W', text: "Actually, I have to work late. Let's make it seven." }
        ],
        question: 'What time will they meet?',
        options: ['At 6:00.', 'At 7:00.', 'At 8:00.'],
        answer: 1,
        translation: '男：我們還是六點見嗎？\n女：其實我得加班，改七點吧。',
        explanation: '聽到 Actually 要提高警覺，原本的六點是干擾選項，改期後的七點才是答案。'
      },
      {
        id: 'L002',
        type: 'listening',
        subType: 'dialogue',
        tags: ['地點推論', '關鍵字捕捉'],
        script: [
          { speaker: 'W', text: 'Excuse me, where can I return these history books?' },
          {
            speaker: 'M',
            text: 'Just drop them in the blue box near the front door, or bring them to the second-floor desk.'
          },
          { speaker: 'W', text: "Thanks! I also want to borrow a novel, so I'll go upstairs." }
        ],
        question: 'Where are the speakers most likely talking?',
        options: ['At a bookstore.', 'At a library.', 'At a post office.'],
        answer: 1,
        translation:
          '女：請問這些歷史書要拿到哪裡還？\n男：直接投進大門旁邊的藍色箱子，或是拿到二樓櫃檯就可以了。\n女：謝謝！我還想借一本小說，所以我上樓好了。',
        explanation:
          '對話中出現 return these history books（歸還歷史書）與 borrow a novel（借小說），兩者皆為圖書館（library）的典型行為，而非買書的書店（bookstore）。'
      }
    ]
  },

  // --------------------------------------------------------------------------
  // 範例題庫 2：文法（Grammar）
  // --------------------------------------------------------------------------
  {
    packId: 'cap_grammar_demo_01',
    fileName: 'grammar_demo_01.json',
    title: '會考文法精選第 1 回（範例）',
    category: 'grammar',
    difficulty: 'standard',
    updatedAt: '2026-12-23T10:00:00Z',
    items: [
      {
        id: 'G001',
        type: 'grammar',
        tags: ['現在完成式', 'since/for'],
        stem: 'My brother ______ in Taipei since he graduated from college.',
        options: ['lives', 'lived', 'has lived', 'is living'],
        answer: 2,
        translation: '我哥哥自從大學畢業後就一直住在台北。',
        explanation: '句尾有 since + 過去式子句，主要子句必用現在完成式（have/has + 過去分詞），表示從過去持續到現在的狀態。'
      },
      {
        id: 'G002',
        type: 'grammar',
        tags: ['關係代名詞', '名詞子句辨析'],
        stem: 'The jacket ______ my aunt bought for me last winter is still my favorite.',
        options: ['who', 'where', 'which', 'what'],
        answer: 2,
        translation: '我阿姨去年冬天買給我的那件外套，現在依然是我的最愛。',
        explanation:
          '先行詞為物品 The jacket，後面子句 my aunt bought (it) for me 缺少受詞，因此必須使用指代「事物」的關係代名詞 which（或 that）。who 指人、where 為關係副詞、what 前面不可有先行詞。'
      }
    ]
  },

  // --------------------------------------------------------------------------
  // 範例題庫 3：閱讀（Reading）
  // --------------------------------------------------------------------------
  {
    packId: 'cap_reading_demo_01',
    fileName: 'reading_demo_01.json',
    title: '會考閱讀測驗第 1 回（範例）',
    category: 'reading',
    difficulty: 'standard',
    updatedAt: '2026-12-23T10:00:00Z',
    items: [
      {
        id: 'R001',
        type: 'reading',
        tags: ['閱讀題組', '海報公告'],
        passageTitle: 'Sunny Bookstore Weekend Sale',
        passage: [
          'All comic books are 20% off this Saturday and Sunday.',
          'If you spend over NT$500, you will get a free tote bag.',
          'Members who show their student ID can also enjoy a free cup of iced tea at our reading corner between 2:00 p.m. and 5:00 p.m.'
        ],
        translation:
          '陽光書店週末特賣\n本週六與週日所有漫畫書一律八折優惠。\n消費滿新台幣 500 元即可免費獲得一個帆布托特包。\n出示學生證的會員，還可在下午 2 點至 5 點之間，於閱讀區免費享用一杯冰紅茶。',
        subQuestions: [
          {
            id: 'R001-1',
            question: 'When can people buy cheaper comic books?',
            options: ['On Friday.', 'On the weekend.', 'Every day.', 'Next Monday.'],
            answer: 1,
            explanation: '文章第一句明確提到 this Saturday and Sunday（本週六與週日），即週末（on the weekend）。'
          },
          {
            id: 'R001-2',
            question:
              'Tom is a member and buys NT$600 worth of comic books at 3:00 p.m. on Sunday with his student ID. What can he get for free?',
            options: [
              'Only a free tote bag.',
              'Only a cup of iced tea.',
              'Both a tote bag and a cup of iced tea.',
              'A free comic book.'
            ],
            answer: 2,
            explanation:
              'Tom 消費 600 元超過 NT$500 可獲得免費托特包；同時他具備會員資格、出示學生證且於下午 3 點（2:00-5:00 p.m. 間）消費，因此兩項免費贈品皆可獲得。'
          }
        ]
      },
      {
        id: 'R002',
        type: 'reading',
        tags: ['閱讀題組', '推論理解', '校園生活'],
        passageTitle: 'A Small Change at Green Junior High',
        passage: [
          'Last semester, students at Green Junior High threw away more than 1,200 plastic cups every week. Most of them came from cold drinks bought right outside the school gate.',
          'To solve the problem, the student club started a "Bring Your Own Cup" program in March. Anyone who brings a reusable cup to the school cafeteria gets a NT$5 discount on every drink. Even better, three drink shops across the street joined the plan too.',
          'After two months, the school\'s weekly plastic cup waste dropped by half. Many students said they did not expect such a simple habit to make such a big difference.'
        ],
        translation:
          '綠色國中的小小改變\n上學期，綠色國中的學生每週丟棄超過 1,200 個塑膠杯，其中大多數來自校門口外買的冷飲。\n為了解決這個問題，學生社團在三月發起了「自備環保杯」計畫。只要攜帶可重複使用的杯子到學校福利社，每杯飲料就能折價 5 元。更棒的是，對街的三家飲料店也加入了這項計畫。\n兩個月後，學校每週的塑膠杯垃圾量減少了一半。許多學生表示，他們沒想到這麼簡單的習慣就能帶來這麼大的改變。',
        subQuestions: [
          {
            id: 'R002-1',
            question: 'How did the student club encourage students to use fewer plastic cups?',
            options: [
              'By banning all cold drinks at school.',
              'By giving a discount to students who bring reusable cups.',
              'By asking students to clean the school gate.',
              'By selling cheaper plastic cups in the cafeteria.'
            ],
            answer: 1,
            explanation:
              '第二段明確說明，只要攜帶可重複使用的杯子（reusable cup）買飲料，即可享每杯折價 5 元（NT$5 discount），這就是社團鼓勵學生的方式。'
          },
          {
            id: 'R002-2',
            question:
              'About how many plastic cups did the students throw away each week two months after the program started?',
            options: ['Around 2,400.', 'Around 1,200.', 'Around 600.', 'Around 100.'],
            answer: 2,
            explanation:
              '第一段提到原本每週丟棄超過 1,200 個，第三段指出兩個月後垃圾量減少一半（dropped by half），因此約為 600 個。'
          }
        ]
      }
    ]
  }
];

/**
 * 供「本地貼上 JSON 測試」功能使用的綜合範例範本（內含三種題型各 1 題）
 */
window.SAMPLE_JSON_TEMPLATE = {
  packId: 'cap_custom_sample',
  title: '自訂綜合測試卷（英聽＋文法＋閱讀）',
  category: 'listening',
  difficulty: 'standard',
  items: [
    window.DEMO_PACKS[0].items[0],
    window.DEMO_PACKS[1].items[0],
    window.DEMO_PACKS[2].items[0]
  ]
};

import type { FridaySermonQuizSet } from '../services/fridaySermonService';

export const LANDMARK_SERMON_QUIZZES: readonly FridaySermonQuizSet[] = [
  {
    id: 'spiritual-fortress-2024',
    title: 'Daily Spiritual Fortress & Prescribed Prayers',
    subtitle: 'Huzoor (aba)’s 23 August 2024 Friday Sermon on continuous daily Tasbeeh for all ages.',
    sermonDates: '23 August 2024',
    ageHint: 'All Ages',
    sourceUrl: 'https://www.alislam.org/friday-sermon/2024-08-23.html',
    questions: [
      {
        id: 'fsq-2024-1',
        prompt:
          'In his Friday Sermon of 23 August 2024, reciting the prescribed daily prayers was compared to entering what kind of protection?',
        options: [
          'A wooden raft on a calm river',
          'A tall mountain in winter',
          'A secure spiritual fortress with iron walls reaching the heavens',
        ],
        correctIndex: 2,
        explanation:
          'Citing a vision of Hazrat Khalifatul Masih III (rh), Huzoor (aba) explained that these prayers place believers inside a secure spiritual fortress.',
        sermonCitation: 'Hazrat Khalifatul Masih V (aba), Friday Sermon, 23 August 2024',
      },
      {
        id: 'fsq-2024-2',
        prompt:
          'How often did Huzoor (aba) advise children aged 7–14 to recite “SubhanAllahi wa biHamdihi, SubhanAllahil-Azim, Allahumma Salli ala Muhammadin wa Aali Muhammad” daily?',
        options: ['Once a month', 'At least 33 times daily', 'Only on Eid'],
        correctIndex: 1,
        explanation:
          'Huzoor (aba) guided: 3–4 times for young children with parents, at least 33 times for children (7–14), at least 100 times for ages 15–25, and 200 times for adults.',
        sermonCitation: 'Hazrat Khalifatul Masih V (aba), Friday Sermon, 23 August 2024',
      },
      {
        id: 'fsq-2024-3',
        prompt:
          'Alongside Tasbeeh & Durood, which two prayers did Huzoor (aba) prescribe for continuous daily recitation?',
        options: [
          'Istighfar (seeking forgiveness) and “Rabbi kullu shai’in khadimuka, Rabbi fahfazni wansurni warhamni”',
          'Only a prayer before travelling',
          'Only a prayer before eating',
        ],
        correctIndex: 0,
        explanation:
          'Huzoor (aba) urged continuous daily recitation of Tasbeeh & Durood, Istighfar, and the prayer seeking Allah’s protection, help, and mercy.',
        sermonCitation: 'Hazrat Khalifatul Masih V (aba), Friday Sermon, 23 August 2024',
      },
      {
        id: 'fsq-2024-4',
        prompt: 'Who did Huzoor (aba) encourage to recite these prescribed prayers every day?',
        options: [
          'Only scholars and elders',
          'Every Ahmadi — with parents gently helping young children join in too',
          'Only during the three days of Jalsa Salana',
        ],
        correctIndex: 1,
        explanation:
          'Huzoor (aba) encouraged every member of the Jama’at, young and old alike, to make these prayers a continuous daily habit.',
        sermonCitation: 'Hazrat Khalifatul Masih V (aba), Friday Sermon, 23 August 2024',
      },
    ],
  },
  {
    id: 'friday-sermon-khilafat',
    title: 'The Blessing of Friday Sermon & Khilafat',
    subtitle: 'Understanding why Muslims around the world gather every Friday to listen.',
    sermonDates: 'Universal Guidance',
    ageHint: 'All Ages',
    sourceUrl: 'https://www.mta.tv/brand/2/friday-sermon',
    questions: [
      {
        id: 'fsq-khilafat-1',
        prompt: 'Where is the weekly Friday Sermon normally delivered live by Hazrat Khalifatul Masih V (aba)?',
        options: [
          'Mubarak Mosque, Islamabad, Tilford, UK',
          'A television studio with no congregation',
          'A different continent every single week',
        ],
        correctIndex: 0,
        explanation:
          'Hazrat Mirza Masroor Ahmad (aba) delivers the Friday Sermon every week from Mubarak Mosque in Islamabad, Tilford, UK, broadcast worldwide via MTA International.',
        sermonCitation: 'MTA International · Friday Sermon Broadcast',
      },
      {
        id: 'fsq-khilafat-2',
        prompt: 'In which year did the weekly Friday Sermon first begin broadcasting on what became MTA International?',
        options: ['1992', '2012', '2020'],
        correctIndex: 0,
        explanation:
          'The Friday Sermon became the very first programme broadcast in August 1992 under Ahmadiyya Muslim Presentation, which grew into MTA International in 1994.',
        sermonCitation: 'MTA International Heritage',
      },
      {
        id: 'fsq-khilafat-3',
        prompt: 'What is the best way for adults and children to benefit from the weekly Friday Sermon?',
        options: [
          'Listening only once a year',
          'Listening attentively, discussing one lesson as a family, and putting it into practice during the week',
          'Only glancing at the date of the sermon',
        ],
        correctIndex: 1,
        explanation:
          'Every Friday Sermon offers practical moral and spiritual guidance — reflecting on even one takeaway together turns listening into lasting good deeds.',
        sermonCitation: 'Official Friday Sermon Guidance',
      },
    ],
  },
];

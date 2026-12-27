/** Natija foizi ekranda va xabarda (v6/F0.5). 300 tadan 1 tasi topilsa "0" emas, "<1" yoziladi. Hisob va reyting o'zgarmaydi. */
export const percentText = (percentage: number, anyRight: unknown) => (percentage === 0 && anyRight ? '<1' : String(percentage));

/** Ball soni yuborilmaydigan ro'yxatlar uchun belgi: faqat 0 ga yaxlitlangan natijada qo'shiladi */
export interface UnderOne { underOne?: true }
export const underOne = (percentage: number | null, score: number): UnderOne => (percentage === 0 && score > 0 ? { underOne: true } : {});

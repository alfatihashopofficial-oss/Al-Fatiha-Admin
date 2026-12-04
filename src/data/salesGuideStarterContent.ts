import { SalesGuideCategoryInfo, SalesGuideLessonRecord } from '../types/commerce';
import { SALES_GUIDE_CATEGORIES } from './salesGuide/categories';
import { CAT_01_TO_03_LESSONS } from './salesGuide/cat01To03';
import { CAT_04_TO_06_LESSONS } from './salesGuide/cat04To06';
import { CAT_07_09_10_LESSONS } from './salesGuide/cat07And09And10';
import { CAT_08_CUSTOMER_COMM_LESSONS } from './salesGuide/cat08CustomerComm';

export { SALES_GUIDE_CATEGORIES };
export type { SalesGuideCategoryInfo };

const CAT_07_LESSONS = CAT_07_09_10_LESSONS.filter((l) => l.categoryId === 'content-caption');
const CAT_09_10_LESSONS = CAT_07_09_10_LESSONS.filter(
  (l) => l.categoryId === 'order-conversion' || l.categoryId === 'increasing-sales'
);

export const STARTER_SALES_GUIDE_LESSONS: SalesGuideLessonRecord[] = [
  ...CAT_01_TO_03_LESSONS,
  ...CAT_04_TO_06_LESSONS,
  ...CAT_07_LESSONS,
  ...CAT_08_CUSTOMER_COMM_LESSONS,
  ...CAT_09_10_LESSONS,
];

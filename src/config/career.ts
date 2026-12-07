import type { BackgroundId, SkillId } from '../engine/types';

/**
 * Карьерные лестницы. mult — оклад относительно стартового оклада предыстории,
 * skill — навык, от которого зависит шанс повышения, need — уровень навыка, при котором шанс нормальный.
 * Студент до диплома не растёт, после диплома идёт по лестнице выпускника от офисной зарплаты.
 */
export interface Ladder {
  skill: SkillId;
  steps: { title: string; mult: number; need: number; years: number }[];
}

export const LADDERS: Record<BackgroundId, Ladder> = {
  student: {
    skill: 'management',
    steps: [
      { title: 'Младший специалист', mult: 1, need: 0, years: 0 },
      { title: 'Специалист', mult: 1.35, need: 0.5, years: 1 },
      { title: 'Старший специалист', mult: 1.8, need: 1.5, years: 1.5 },
      { title: 'Руководитель группы', mult: 2.4, need: 3, years: 2 },
      { title: 'Начальник отдела', mult: 3.2, need: 4.5, years: 2.5 },
      { title: 'Директор по направлению', mult: 4.4, need: 6, years: 3 },
    ],
  },
  office: {
    skill: 'management',
    steps: [
      { title: 'Менеджер', mult: 1, need: 0, years: 0 },
      { title: 'Старший менеджер', mult: 1.2, need: 2.5, years: 1 },
      { title: 'Руководитель группы', mult: 1.5, need: 3.5, years: 1.5 },
      { title: 'Начальник отдела', mult: 1.95, need: 5, years: 2 },
      { title: 'Директор по направлению', mult: 2.7, need: 6.5, years: 2.5 },
      { title: 'Вице-президент', mult: 3.7, need: 8, years: 3 },
    ],
  },
  seller: {
    skill: 'sales',
    steps: [
      { title: 'Продавец-консультант', mult: 1, need: 0, years: 0 },
      { title: 'Старший продавец', mult: 1.2, need: 3.5, years: 1 },
      { title: 'Администратор магазина', mult: 1.5, need: 4.5, years: 1.5 },
      { title: 'Директор магазина', mult: 2, need: 5.5, years: 2 },
      { title: 'Региональный управляющий', mult: 2.8, need: 7, years: 2.5 },
      { title: 'Директор розничной сети', mult: 3.9, need: 8.5, years: 3 },
    ],
  },
  programmer: {
    skill: 'it',
    steps: [
      { title: 'Разработчик', mult: 1, need: 0, years: 0 },
      { title: 'Старший разработчик', mult: 1.25, need: 7, years: 1.5 },
      { title: 'Ведущий разработчик', mult: 1.5, need: 8, years: 2 },
      { title: 'Техлид', mult: 1.8, need: 9, years: 2.5 },
      { title: 'Архитектор', mult: 2.2, need: 9.6, years: 3 },
      { title: 'Технический директор', mult: 2.7, need: 10, years: 3 },
    ],
  },
};

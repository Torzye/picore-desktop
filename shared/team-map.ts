import { groupRecipients, mentionMembers } from './group-mentions.ts';

export const departmentName = (profile) => profile?.department?.trim() || '常规';

export function mapDirectory(bots, departments) {
  const visible = bots.filter((bot) => !bot.profile?.hidden);
  const sections = [
    ...new Set(['常规', ...departments, ...visible.map((bot) => departmentName(bot.profile))]),
  ].map((name) => ({ name, bots: visible.filter((bot) => departmentName(bot.profile) === name) }));
  const names = mentionMembers([
    ...[...visible]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((bot) => ({ ...bot, botIds: [bot.id] })),
    ...sections
      .filter((section) => section.bots.length)
      .map((section) => ({
        id: 'department:' + section.name,
        name: section.name,
        botIds: section.bots.map((bot) => bot.id),
        department: true,
      })),
  ]);
  return { visible, sections, names };
}

export function mapTargets(text, names) {
  return [...new Set(groupRecipients(text, names).recipients.flatMap((choice) => choice.botIds))];
}

export function mentionMembers(bots) {
  const used = new Set(['everyone']);
  return bots.map((bot) => {
    const name =
      bot.name
        .trim()
        .replace(/[@＠\r\n]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'Bot';
    let alias = name;
    for (let i = 2; used.has(alias.toLowerCase()); i++) alias = name + ' (' + i + ')';
    used.add(alias.toLowerCase());
    return { ...bot, alias };
  });
}

const mentionBoundary = /[\s([{（【，、。！？；：,!?;:]/u;
const mentionEnd = /[\s,!?;:.，。！？；：、）】》)\]}]/u;

export function mentionStart(text, cursor) {
  const before = text.slice(0, cursor);
  const start = Math.max(before.lastIndexOf('@'), before.lastIndexOf('＠'));
  if (start < 0 || (start > 0 && !mentionBoundary.test(before[start - 1]))) return null;
  const query = before.slice(start + 1);
  return /[\n\r,!?;:，。！？；：、]/u.test(query) ? null : { start, end: cursor, query };
}

export function groupRecipients(text, members) {
  const names = [{ alias: 'everyone' }, ...members].sort((a, b) => b.alias.length - a.alias.length);
  const recipients = new Set();
  let hasMention = false;
  for (const match of text.matchAll(/[@＠]/g)) {
    const index = match.index;
    if (index > 0 && !mentionBoundary.test(text[index - 1])) continue;
    hasMention = true;
    const rest = text.slice(index + 1).toLowerCase();
    const member = names.find(
      ({ alias }) =>
        rest.startsWith(alias.toLowerCase()) &&
        (!rest[alias.length] || mentionEnd.test(rest[alias.length])),
    );
    if (!member) continue;
    if (member.alias === 'everyone') return { recipients: members, hasMention };
    recipients.add(member.id);
  }
  return { recipients: members.filter((member) => recipients.has(member.id)), hasMention };
}

export function groupPostId(sendId) {
  return sendId?.startsWith('group:') ? sendId.slice(0, sendId.lastIndexOf(':')) : null;
}

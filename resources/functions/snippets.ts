export interface SnippetContext {
  now: Date
  uuid: () => string
  /** Read only when the snippet asks for {clipboard}, so unrelated snippets never touch the pasteboard. */
  clipboard: () => Promise<string>
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0')
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

function date(now: Date) { return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` }
function time(now: Date) { return `${pad(now.getHours())}:${pad(now.getMinutes())}` }

export const snippetPlaceholders = ['date', 'time', 'datetime', 'weekday', 'month', 'day', 'year', 'iso', 'timestamp', 'uuid', 'clipboard'] as const

/**
 * Fill {date}, {time}, {datetime}, {weekday}, {month}, {day}, {year}, {iso}, {timestamp}, {uuid} and {clipboard}.
 * {{date}} stays as the literal {date}. Unknown names are left exactly as written.
 */
export async function expandSnippet(text: string, context: SnippetContext): Promise<string> {
  const values: Record<string, () => string | Promise<string>> = {
    date: () => date(context.now),
    time: () => time(context.now),
    datetime: () => `${date(context.now)} ${time(context.now)}`,
    weekday: () => weekdays[context.now.getDay()]!,
    month: () => months[context.now.getMonth()]!,
    day: () => pad(context.now.getDate()),
    year: () => pad(context.now.getFullYear(), 4),
    iso: () => context.now.toISOString(),
    timestamp: () => String(Math.floor(context.now.getTime() / 1000)),
    uuid: () => context.uuid(),
    clipboard: () => context.clipboard(),
  }
  let output = ''
  let last = 0
  for (const match of text.matchAll(/\{\{(\w+)\}\}|\{(\w+)\}/g)) {
    output += text.slice(last, match.index)
    last = match.index + match[0].length
    if (match[1] && Object.hasOwn(values, match[1])) output += `{${match[1]}}`
    else if (match[2] && Object.hasOwn(values, match[2])) output += await values[match[2]]!()
    else output += match[0]
  }
  return output + text.slice(last)
}

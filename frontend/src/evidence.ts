const tokenPattern = /[\p{L}\p{N}]+(?:[._/:-][\p{L}\p{N}]+)*/gu
const simpleWords = new Set([
  'about', 'after', 'again', 'also', 'and', 'are', 'before', 'can', 'could', 'does',
  'for', 'from', 'have', 'into', 'issue', 'just', 'more', 'not', 'only', 'see',
  'should', 'some', 'that', 'the', 'then', 'there', 'this', 'use', 'was', 'were',
  'when', 'which', 'will', 'with', 'would', 'you', 'your',
])

function isIdentifier(token: string) {
  return token.length >= 4 && (
    /[._/:]|\d/.test(token) || /^[A-Z]{4,}$/.test(token) || /[a-z][A-Z]/.test(token)
  )
}

function phrases(text: string) {
  const candidates = new Map<string, { label: string; weight: number }>()
  for (const line of text.split(/\r?\n/)) {
    const words = Array.from(line.matchAll(tokenPattern), (match) => ({
      text: match[0], start: match.index ?? 0,
    }))
    for (let start = 0; start < words.length; start++) {
      const token = words[start].text
      if (isIdentifier(token)) candidates.set(token.toLowerCase(), { label: token, weight: 5 })

      let meaningful = 0
      for (let end = start; end < Math.min(start + 4, words.length); end++) {
        const word = words[end]
        if (end > start) {
          const previous = words[end - 1]
          if (!/^[\t ]+$/.test(line.slice(previous.start + previous.text.length, word.start))) break
        }
        if (word.text.length >= 3 && !simpleWords.has(word.text.toLowerCase())) meaningful += 1
        if (meaningful < 2) continue
        const label = words.slice(start, end + 1).map((part) => part.text).join(' ')
        if (label.length <= 90) candidates.set(label.toLowerCase(), { label, weight: meaningful + 2 })
      }
    }
  }
  return candidates
}

export function sharedEvidence(draft: string, original: string): string[] {
  const fromDraft = phrases(draft)
  const fromOriginal = phrases(original.slice(0, 24000))
  const shared = [...fromDraft.entries()]
    .filter(([key]) => fromOriginal.has(key))
    .sort(([a, left], [b, right]) => right.weight - left.weight || b.length - a.length)
  const selected: string[] = []
  for (const [key, evidence] of shared) {
    if (selected.some((label) => (' ' + label.toLowerCase() + ' ').includes(' ' + key + ' '))) continue
    selected.push(evidence.label)
    if (selected.length === 6) break
  }
  return selected
}

export function evidencePattern(evidence: string[]): RegExp | null {
  if (!evidence.length) return null
  // The tokenizer admits dots as the only regex metacharacter in evidence.
  const parts = [...evidence].sort((a, b) => b.length - a.length).map((phrase) =>
    phrase.replace(/\./g, '\\.').replace(/ /g, '[\\t ]+'))
  return new RegExp('(?<![\\p{L}\\p{N}_])(?:' + parts.join('|') + ')(?![\\p{L}\\p{N}_])', 'giu')
}

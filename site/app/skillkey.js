// skillkey.js: which of the data/skills files holds a skill. Shared by the page and tools/ffbe-skills.mjs.
export const BUCKETS = 128;
export function skillBucket(name) { let h = 7; for (const c of String(name)) h = (h * 31 + c.codePointAt(0)) % 1000003; return h % BUCKETS; }
export const skillHref = name => `#/skill/${encodeURIComponent(name)}`;

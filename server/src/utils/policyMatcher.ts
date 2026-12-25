/**
 * Prescription & Restricted Medicine Policy Engine:
 * - Normalized Keyword Trie for O(L) exact token/phrase matching (independent of rule count)
 * - Bounded Levenshtein fuzzy matching to catch common misspellings of Schedule H/H1/X/Banned drugs
 * - Atomic in-memory rebuild when Admin updates rules
 */

export type PolicyCategory =
  | 'OTC'
  | 'SCHEDULE_H'
  | 'SCHEDULE_H1'
  | 'SCHEDULE_X'
  | 'CONTROLLED'
  | 'BANNED';

export interface PolicyRule {
  id: string;
  keyword: string;
  category: PolicyCategory;
  requiresRx: boolean;
  blockBroadcast: boolean;
  strictness: 'LOW' | 'MEDIUM' | 'HIGH';
  description: string | null;
  isActive: boolean;
}

export interface ClassificationResult {
  category: PolicyCategory;
  requiresRx: boolean;
  blockBroadcast: boolean;
  matchedKeyword: string | null;
  matchType: 'EXACT' | 'FUZZY' | 'NONE';
  strictness: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  reason: string;
}

const SEVERITY_ORDER: Record<PolicyCategory, number> = {
  OTC: 0,
  SCHEDULE_H: 1,
  SCHEDULE_H1: 2,
  SCHEDULE_X: 3,
  CONTROLLED: 4,
  BANNED: 5,
};

function normalize(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string, maxDist = 2): number {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    let minInRow = dp[0];
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
      if (dp[j] < minInRow) minInRow = dp[j];
    }
    if (minInRow > maxDist) return maxDist + 1;
  }
  return dp[b.length];
}

interface TrieNode {
  children: Map<string, TrieNode>;
  rule?: PolicyRule;
}

export class PolicyMatcherEngine {
  private root: TrieNode = { children: new Map() };
  private activeRules: PolicyRule[] = [];

  rebuild(rules: PolicyRule[]): void {
    const newRoot: TrieNode = { children: new Map() };
    const active = rules.filter((r) => r.isActive);

    for (const rule of active) {
      const kw = normalize(rule.keyword);
      if (!kw) continue;
      let node = newRoot;
      for (const ch of kw) {
        if (!node.children.has(ch)) {
          node.children.set(ch, { children: new Map() });
        }
        node = node.children.get(ch)!;
      }
      node.rule = rule;
    }

    this.root = newRoot;
    this.activeRules = active;
  }

  get ruleCount(): number {
    return this.activeRules.length;
  }

  classify(query: string): ClassificationResult {
    const text = normalize(query);
    if (!text) {
      return {
        category: 'OTC',
        requiresRx: false,
        blockBroadcast: false,
        matchedKeyword: null,
        matchType: 'NONE',
        strictness: null,
        reason: 'Empty query defaults to OTC.',
      };
    }

    let bestRule: PolicyRule | null = null;
    let bestMatchType: 'EXACT' | 'FUZZY' | 'NONE' = 'NONE';

    // 1. O(L) Trie substring/token scan from each word boundary
    for (let i = 0; i < text.length; i++) {
      if (i > 0 && text[i - 1] !== ' ' && text[i - 1] !== '-') continue;
      let node: TrieNode | undefined = this.root;
      for (let j = i; j < text.length; j++) {
        node = node.children.get(text[j]);
        if (!node) break;
        const nextChar = text[j + 1];
        const isBoundary = !nextChar || nextChar === ' ' || nextChar === '-';
        if (node.rule && isBoundary) {
          if (
            !bestRule ||
            SEVERITY_ORDER[node.rule.category] > SEVERITY_ORDER[bestRule.category]
          ) {
            bestRule = node.rule;
            bestMatchType = 'EXACT';
          }
        }
      }
    }

    // 2. Bounded Levenshtein fuzzy match against individual tokens (catches typos)
    if (!bestRule) {
      const tokens = text.split(/[\s-]+/).filter((t) => t.length >= 5);
      for (const token of tokens) {
        for (const rule of this.activeRules) {
          const kw = normalize(rule.keyword);
          if (kw.includes(' ') || kw.length < 5) continue;
          const allowedDist = kw.length >= 8 ? 2 : 1;
          const dist = levenshtein(token, kw, allowedDist);
          if (dist <= allowedDist) {
            if (
              !bestRule ||
              SEVERITY_ORDER[rule.category] > SEVERITY_ORDER[bestRule.category]
            ) {
              bestRule = rule;
              bestMatchType = 'FUZZY';
            }
          }
        }
      }
    }

    if (!bestRule) {
      return {
        category: 'OTC',
        requiresRx: false,
        blockBroadcast: false,
        matchedKeyword: null,
        matchType: 'NONE',
        strictness: null,
        reason: 'No restricted medicine rule matched. Eligible for instant broadcast.',
      };
    }

    if (bestRule.blockBroadcast || bestRule.category === 'BANNED') {
      return {
        category: bestRule.category,
        requiresRx: true,
        blockBroadcast: true,
        matchedKeyword: bestRule.keyword,
        matchType: bestMatchType,
        strictness: bestRule.strictness,
        reason:
          bestRule.description ||
          `${bestRule.category} medicine blocked by platform safety policy.`,
      };
    }

    return {
      category: bestRule.category,
      requiresRx: bestRule.requiresRx,
      blockBroadcast: false,
      matchedKeyword: bestRule.keyword,
      matchType: bestMatchType,
      strictness: bestRule.strictness,
      reason:
        bestRule.description ||
        `Classified as ${bestRule.category}. Valid prescription upload & pharmacist verification required before pickup.`,
    };
  }
}

export const policyMatcher = new PolicyMatcherEngine();

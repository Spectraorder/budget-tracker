export const CATEGORIES = [
  'Dining', 'Groceries', 'Shopping', 'Transport', 'Travel', 'Entertainment', 'Subscriptions',
  'Bills & Utilities', 'Housing', 'Health', 'Personal Care', 'Education', 'Services', 'Home',
  'Gifts & Charity', 'Loans', 'Fees', 'Other', 'Income', 'Transfer',
];

// Not counted as spending
export const NON_SPEND = ['Income', 'Transfer'];

// Budgets are set per group (plus one overall limit), not per category.
export const GROUPS = [
  { key: 'Food', color: '#d38a3a', cats: ['Dining', 'Groceries'] },
  { key: 'Bills & housing', color: '#b8962f', cats: ['Housing', 'Bills & Utilities', 'Subscriptions', 'Loans'] },
  { key: 'Shopping', color: '#c0628f', cats: ['Shopping', 'Home'] },
  { key: 'Getting around', color: '#4f8fbf', cats: ['Transport', 'Travel'] },
  { key: 'Fun', color: '#8c74c9', cats: ['Entertainment'] },
  { key: 'Everything else', color: '#8d8d8d', cats: ['Health', 'Personal Care', 'Education', 'Services', 'Gifts & Charity', 'Fees', 'Other'] },
];
export const BUDGET_KEYS = ['total', ...GROUPS.map((g) => `group:${g.key}`)];

const SUBSCRIPTION_RE = /netflix|spotify|hulu|disney|youtube|apple\.com\/bill|icloud|google \*(storage|one)|chatgpt|openai|anthropic|claude|adobe|prime video|amazon prime|max\.com|hbo|paramount|peacock|audible|patreon|github|notion|dropbox|microsoft 365|xbox|playstation|nintendo|crunchyroll/i;

function fromPlaid(primary, detailed) {
  switch (primary) {
    case 'FOOD_AND_DRINK': return detailed === 'FOOD_AND_DRINK_GROCERIES' ? 'Groceries' : 'Dining';
    case 'GENERAL_MERCHANDISE': return 'Shopping';
    case 'TRANSPORTATION': return 'Transport';
    case 'TRAVEL': return 'Travel';
    case 'ENTERTAINMENT': return 'Entertainment';
    case 'RENT_AND_UTILITIES': return detailed === 'RENT_AND_UTILITIES_RENT' ? 'Housing' : 'Bills & Utilities';
    case 'MEDICAL': return 'Health';
    case 'PERSONAL_CARE': return 'Personal Care';
    case 'GENERAL_SERVICES':
      return detailed === 'GENERAL_SERVICES_EDUCATION' ? 'Education'
        : detailed === 'GENERAL_SERVICES_INSURANCE' ? 'Bills & Utilities' : 'Services';
    case 'HOME_IMPROVEMENT': return 'Home';
    case 'GOVERNMENT_AND_NON_PROFIT': return 'Gifts & Charity';
    case 'LOAN_PAYMENTS': return detailed === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT' ? 'Transfer' : 'Loans';
    case 'TRANSFER_IN':
    case 'TRANSFER_OUT': return 'Transfer';
    case 'INCOME': return 'Income';
    case 'BANK_FEES': return 'Fees';
    default: return 'Other';
  }
}

export function categorize(tx, rules) {
  const text = `${tx.merchant || ''} ${tx.name || ''}`.toLowerCase();
  for (const r of rules) if (text.includes(r.pattern.toLowerCase())) return r.category;
  const pfc = tx.personal_finance_category || {};
  const cat = fromPlaid(pfc.primary, pfc.detailed);
  if (cat !== 'Transfer' && cat !== 'Income' && SUBSCRIPTION_RE.test(text)) return 'Subscriptions';
  return cat;
}

// ~40 mock persona accounts (mix of customer/staff, Mainland/HK/Taiwan names).
// These own the seeded comments. They use random password hashes and are not
// meant for direct login — the demo path is name-only sign_in.
export const PERSONAS = [
  { display_name: 'Li Wei', role: 'customer' },
  { display_name: 'Chen Jing', role: 'customer' },
  { display_name: 'Wong Ka Ming', role: 'customer' },
  { display_name: 'Zhang Hao', role: 'customer' },
  { display_name: 'Lin Mei', role: 'customer' },
  { display_name: 'Aaron Lau', role: 'customer' },
  { display_name: 'Sophia Tan', role: 'staff' },
  { display_name: 'Marcus Ng', role: 'staff' },
  { display_name: 'Vivian Ho', role: 'staff' },
  { display_name: 'Daniel Sun', role: 'customer' },
  { display_name: 'Wang Fang', role: 'customer' },
  { display_name: 'Liu Yang', role: 'customer' },
  { display_name: 'Cheung Wai', role: 'customer' },
  { display_name: 'Priya Sharma', role: 'customer' },
  { display_name: 'Kevin Chan', role: 'staff' },
  { display_name: 'Grace Lim', role: 'staff' },
  { display_name: 'Zhao Lei', role: 'customer' },
  { display_name: 'Huang Min', role: 'customer' },
  { display_name: 'Eric Wong', role: 'customer' },
  { display_name: 'Natalie Cho', role: 'customer' },
  { display_name: 'Sun Li', role: 'customer' },
  { display_name: 'Tommy Yip', role: 'customer' },
  { display_name: 'Rachel Koh', role: 'staff' },
  { display_name: 'Wu Tao', role: 'customer' },
  { display_name: 'Jasmine Lee', role: 'customer' },
  { display_name: 'Patrick Fung', role: 'customer' },
  { display_name: 'Zhou Xin', role: 'customer' },
  { display_name: 'Carmen Tsang', role: 'customer' },
  { display_name: 'Brian Ng', role: 'staff' },
  { display_name: 'Yvonne Lam', role: 'customer' },
  { display_name: 'Gao Yan', role: 'customer' },
  { display_name: 'Samuel Tan', role: 'customer' },
  { display_name: 'Mandy Choi', role: 'customer' },
  { display_name: 'He Jun', role: 'customer' },
  { display_name: 'Iris Wong', role: 'staff' },
  { display_name: 'Xu Ming', role: 'customer' },
  { display_name: 'Felix Ho', role: 'customer' },
  { display_name: 'Crystal Yeung', role: 'customer' },
  { display_name: 'Deng Chao', role: 'customer' },
  { display_name: 'Olivia Sze', role: 'customer' },
];

export function makeSccaAccounts(n, password) {
  return Array.from({ length: n }, (_, i) => ({
    username: `scca${i + 1}`,
    display_name: `SCCA ${i + 1}`,
    role: 'cio',
    password,
  }));
}

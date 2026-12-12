// Roles and what each may do, modelled on the course monitor's matrix.
// The table below is the default; a super user can change it from the
// admin page, and the saved copy lives in Firestore config/permissions.
// The app reads these to show or hide things. The Firestore rules are
// what actually protect other people's data.

export const ROLES = [
  { id: 'super_user', en: 'Super user', ar: 'مشرف عام' },
  { id: 'admin', en: 'Admin', ar: 'مدير' },
  { id: 'supervisor', en: 'Supervisor', ar: 'مشرف بحث' },
  { id: 'user', en: 'Researcher', ar: 'باحث' },
];

export const PERMISSIONS = [
  { id: 'useAi', en: 'Use the AI tools', ar: 'استخدام أدوات الذكاء الاصطناعي' },
  { id: 'cloudSync', en: 'Keep keys and projects in the account', ar: 'حفظ المفاتيح والمشاريع في الحساب' },
  { id: 'exportData', en: 'Download a backup', ar: 'تنزيل نسخة احتياطية' },
  { id: 'supervise', en: 'Review students’ work', ar: 'مراجعة أعمال الطلاب' },
  { id: 'viewAdmin', en: 'Open the admin page', ar: 'فتح صفحة الإدارة' },
  { id: 'manageUsers', en: 'Change roles and block accounts', ar: 'تغيير الأدوار وإيقاف الحسابات' },
  { id: 'viewUsage', en: 'See usage', ar: 'عرض الاستخدام' },
  { id: 'manageDatabase', en: 'Manage the database', ar: 'إدارة قاعدة البيانات' },
  { id: 'managePermissions', en: 'Change this table', ar: 'تعديل هذا الجدول' },
];

const all = (value) => Object.fromEntries(PERMISSIONS.map((p) => [p.id, value]));

export const DEFAULT_ROLE_PERMISSIONS = {
  super_user: all(true),
  admin: { ...all(true), managePermissions: false },
  supervisor: { ...all(false), useAi: true, cloudSync: true, exportData: true, supervise: true },
  user: { ...all(false), useAi: true, cloudSync: true, exportData: true },
};

export const roleLabel = (id, arabic = false) => {
  const r = ROLES.find((x) => x.id === id) || ROLES[ROLES.length - 1];
  return arabic ? r.ar : r.en;
};

// The permissions a super user may switch on or off for one person, on top
// of their role (the course monitor's "Custom perms"). The admin ones stay
// with the role, because the Firestore rules check the role, not this list.
export const PERSONAL_PERMISSIONS = ['useAi', 'cloudSync', 'exportData', 'supervise'];

/** Keep only true/false values for the permissions a person can be given. */
export function cleanOverrides(overrides) {
  const out = {};
  for (const id of PERSONAL_PERMISSIONS) {
    if (typeof overrides?.[id] === 'boolean') out[id] = overrides[id];
  }
  return out;
}

/**
 * What one account may do. A blocked account keeps its own device copy but
 * loses everything that reaches the cloud or the admin page. A super user
 * always keeps managePermissions, so the table can never lock everyone out.
 * account.permissions holds one person's own changes to their role's set.
 */
export function permissionsFor(account, table = DEFAULT_ROLE_PERMISSIONS) {
  if (!account) return { ...all(false), useAi: true, exportData: true };
  const role = ROLES.some((r) => r.id === account.role) ? account.role : 'user';
  const base = { ...DEFAULT_ROLE_PERMISSIONS[role], ...(table?.[role] || {}), ...cleanOverrides(account.permissions) };
  if (role === 'super_user') return all(true);
  if (account.status === 'blocked') return { ...all(false), exportData: true };
  return Object.fromEntries(PERMISSIONS.map((p) => [p.id, Boolean(base[p.id])]));
}

/** Which roles this person may hand out: admins up to supervisor, super users any. */
export function assignableRoles(myRole) {
  if (myRole === 'super_user') return ROLES.map((r) => r.id);
  if (myRole === 'admin') return ['supervisor', 'user'];
  return [];
}

/** May `me` change `target`? Never yourself, and only a super user touches admins. */
export function canManage(me, target) {
  if (!me || !target || me.uid === target.uid) return false;
  if (me.role === 'super_user') return true;
  if (me.role === 'admin') return !['admin', 'super_user'].includes(target.role);
  return false;
}

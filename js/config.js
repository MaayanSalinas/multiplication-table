// פרטי החיבור ל-Supabase. שני הערכים ציבוריים מעצם הגדרתם ונמצאים בכל אפליקציה שמדברת עם Supabase:
// ההגנה על הנתונים היא כללי ה-RLS במסד הנתונים, לא הסתרת המפתח.
// המפתח הסודי (secret / service_role) לא נכנס לכאן לעולם.

export const SUPABASE_URL = 'https://idarxmpuqmbkjvgebwxj.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_dsXx3hKLZPlZ8UECF-pAew_2IrtsAwx';

// הכתובת של מסך הניהול (אחרי ה-#). אין אליה שום קישור אצל בני המשפחה.
export const ADMIN_ROUTE = 'ryppgavjr6';

// גרסת הקבצים של מסך הניהול. מעלים אותה בכל שינוי במסך הניהול, כדי שהדפדפן לא ישתמש בעותק ישן.
// (צריך להעלות גם את ?v= בשורות ה-import שבראש js/admin/index.js)
export const ADMIN_VERSION = '3';

import { getSupabaseAdminClient } from '../db/supabase.js';

async function main(): Promise<void> {
  const [, , email, password] = process.argv;

  if (!email || !password || password.length < 6) {
    console.error('Usage: npm run dev:create-user -- <email> <password (min 6 chars)>');
    process.exit(1);
  }

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.auth.admin.createUser({
    email: email.trim(),
    password,
    email_confirm: true,
  });

  if (error) {
    console.error(`Failed to create user: ${error.message}`);
    process.exit(1);
  }

  console.log(`Created confirmed Supabase Auth user: ${data.user.email} (id: ${data.user.id})`);
}

void main();

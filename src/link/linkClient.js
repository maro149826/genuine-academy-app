// 학생·학부모 링크 전용 접속. 로그인 세션을 쓰지 않고(선생님이 같은 브라우저에 로그인돼 있어도 섞이지 않게)
// 링크 토큰을 x-student-token 헤더로 보낸다. DB는 이 토큰의 학생 것만 돌려준다.
import { createClient } from '@supabase/supabase-js';

export function linkClient(token) {
  return createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    global: { headers: { 'x-student-token': token } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'genuine-link' },
  });
}

import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

// 로그인 세션과 staff 행(이름·역할)을 함께 읽는다.
// state: 'loading' | 'signed-out' | 'not-staff' | 'ready'
export function useStaff() {
  const [state, setState] = useState({ status: 'loading', staff: null });

  useEffect(() => {
    let alive = true;
    async function load(session) {
      if (!session) {
        if (alive) setState({ status: 'signed-out', staff: null });
        return;
      }
      const { data } = await supabase
        .from('staff').select('user_id, name, role')
        .eq('user_id', session.user.id).maybeSingle();
      if (!alive) return;
      setState(data ? { status: 'ready', staff: data } : { status: 'not-staff', staff: null });
    }
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      // 콜백 안에서 바로 쿼리하면 auth 잠금과 겹칠 수 있어 다음 틱으로 미룬다
      setTimeout(() => load(session), 0);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  return state;
}

import { useCallback, useEffect, useRef, useState } from 'react';

export function useToast() {
  const [text, setText] = useState('');
  const timer = useRef();
  const show = useCallback((t) => {
    setText(t);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setText(''), 2600);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [text, show];
}

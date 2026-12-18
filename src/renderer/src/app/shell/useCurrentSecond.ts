import {useEffect, useState} from 'react';

const SECOND_MS = 1000;

/** Follows the wall clock, rescheduling against its next whole second. */
export function useCurrentSecond(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = (): void => {
      const current = new Date();
      setNow(current);
      timer = setTimeout(update, SECOND_MS - (Date.now() % SECOND_MS));
    };
    update();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

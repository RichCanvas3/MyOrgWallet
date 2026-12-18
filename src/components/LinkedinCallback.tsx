import { useEffect } from 'react';

export default function LinkedinCallback() {
  useEffect(() => {
    window.location.replace('/linkedin-callback.html' + window.location.search);
  }, []);
  return <p role="status">Returning from LinkedIn…</p>;
}

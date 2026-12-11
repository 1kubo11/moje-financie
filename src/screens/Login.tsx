import { useState } from 'react';
import { supabase, supabaseConfigured } from '../supabase';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setErr(error.message === 'Invalid login credentials' ? 'Nesprávny e-mail alebo heslo.' : error.message);
  }

  return (
    <div className="center-screen login">
      <form className="card login-card" onSubmit={submit}>
        <div className="login-logo">€</div>
        <h1>Moje financie</h1>
        <p className="muted">Prihlás sa do svojho účtu</p>
        {!supabaseConfigured && (
          <p className="error">Chýba nastavenie Supabase (VITE_SUPABASE_URL a VITE_SUPABASE_ANON_KEY). Pozri README.</p>
        )}
        <label className="field">
          <span className="field-label">E-mail</span>
          <input className="input" type="email" autoComplete="username" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">Heslo</span>
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {err && <p className="error">{err}</p>}
        <button className="btn primary block big" disabled={busy || !supabaseConfigured}>
          {busy ? 'Prihlasujem…' : 'Prihlásiť sa'}
        </button>
      </form>
    </div>
  );
}

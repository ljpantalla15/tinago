import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { showToast } from '../components/Toast.jsx';
import { PrivacyNoticeDialog } from '../components/PrivacyNotice.jsx';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Icon } from '@/lib/icons';

// Login: logo and center name on the grey page, the form in one white group.
export function LoginPage() {
  const { login, loading } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const user = await login(username, password);
      showToast({ type: 'success', message: `Signed in as ${user.full_name}.` });
      navigate(user.role === 'ADMIN' ? '/users' : '/');
    } catch (err) {
      const msg = err instanceof TypeError ? 'Cannot reach the server. Check your connection and try again.' : err.message || 'Sign-in failed. Check your username and password.';
      setError(msg);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--page)] px-4 py-8" data-login-page>
      <main className="w-full max-w-sm">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="rounded-[26px] bg-background p-4"><img src="/naga-logo.svg" alt="Naga City" width="72" height="72" /></span>
          <h1 className="mt-2 text-[1.875rem] font-bold leading-tight tracking-tight">Barangay Tinago Health Center</h1>
          <p className="text-muted-foreground">Resident Profiling and Masterlist System</p>
        </div>

        <section className="mt-7 rounded-[26px] bg-background p-6">
        <h2 className="text-xl font-bold">Sign in</h2>
        <p className="mt-1 text-muted-foreground">Use your health center staff account.</p>

        {error && (
          <Alert variant="destructive" className="mt-4" role="alert">
            <Icon.Error size={20} strokeWidth={2} aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="login-username" className="text-base font-bold">Username</Label>
            <div className="relative">
              <Icon.Me size={20} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-12 pl-11" id="login-username" type="text" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus autoComplete="username" autoCapitalize="none" />
            </div>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="login-password" className="text-base font-bold">Password</Label>
              <button type="button" className="min-h-12 rounded-lg px-3 font-bold text-primary underline underline-offset-2" onClick={() => setShowPassword(!showPassword)} aria-controls="login-password" aria-pressed={showPassword}>
                {showPassword ? 'Hide password' : 'Show password'}
              </button>
            </div>
            <div className="relative">
              <Icon.Password size={20} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-12 pl-11" id="login-password" type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </div>
          </div>
          <Button type="submit" size="field" className="sm:w-full" disabled={loading}>
            {loading ? 'Signing in' : 'Sign in'}
          </Button>
        </form>
        </section>

        <p className="mt-6 px-2 text-center text-sm text-muted-foreground">
          Every change is logged under your name. By signing in you agree to handle resident data according to the{' '}
          <button type="button" className="min-h-12 rounded-lg font-bold text-primary underline underline-offset-2" onClick={() => setPrivacyOpen(true)}>data privacy notice</button>.
        </p>
        <PrivacyNoticeDialog isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />
      </main>
    </div>
  );
}

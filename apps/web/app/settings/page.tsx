"use client";

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '../../lib/auth-context';
import { api, ApiClientError } from '../../lib/api-client';
import { useToast } from '../../components/ui/toast';
import {
  UserIcon,
  LockIcon,
  ShieldIcon,
  LogOutIcon,
  CheckCircleIcon,
  AlertCircleIcon,
  SparklesIcon,
} from '../../components/ui/icons';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../../components/ui/card';
import { Tabs } from '../../components/ui/tabs';

export default function SettingsPage() {
  const router = useRouter();
  const { user, isLoading, refreshUser, logout } = useAuth();
  const { success, error: toastError } = useToast();

  const [activeTab, setActiveTab] = useState<'profile' | 'change-pin' | 'reset-pin'>('profile');

  // Profile Edit
  const [name, setName] = useState('');
  const [isUpdatingName, setIsUpdatingName] = useState(false);

  // Change PIN
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [isChangingPin, setIsChangingPin] = useState(false);

  // Reset PIN Flow
  const [resetToken, setResetToken] = useState('');
  const [resetNewPin, setResetNewPin] = useState('');
  const [resetConfirmPin, setResetConfirmPin] = useState('');
  const [isStartingReset, setIsStartingReset] = useState(false);
  const [isCompletingReset, setIsCompletingReset] = useState(false);
  const [resetInitiated, setResetInitiated] = useState(false);

  useEffect(() => {
    if (!isLoading && (!user || user.status === 'PENDING_PIN')) {
      router.replace(user?.status === 'PENDING_PIN' ? '/onboarding/pin' : '/');
    } else if (user) {
      setName(user.name);
    }
  }, [user, isLoading, router]);

  // Update Name
  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isUpdatingName) return;

    setIsUpdatingName(true);
    try {
      await api.me.update(name.trim());
      success('Profile Updated', 'Display name updated successfully.');
      await refreshUser();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Update Failed', err.message);
      } else {
        toastError('Failed', 'Could not update profile name.');
      }
    } finally {
      setIsUpdatingName(false);
    }
  };

  // Change PIN
  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.length !== 6 || newPin !== confirmNewPin || currentPin.length !== 6 || isChangingPin) return;

    setIsChangingPin(true);
    try {
      await api.security.changePin(currentPin, newPin, confirmNewPin);
      success('PIN Changed', 'Your transaction PIN was updated and other active sessions were revoked.');
      setCurrentPin('');
      setNewPin('');
      setConfirmNewPin('');
      await refreshUser();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('PIN Change Failed', err.message);
      } else {
        toastError('Failed', 'Could not change PIN.');
      }
    } finally {
      setIsChangingPin(false);
    }
  };

  // Start PIN Reset
  const handleStartReset = async () => {
    if (!user || isStartingReset) return;
    setIsStartingReset(true);
    try {
      const res = await api.security.startPinReset(user.email);
      setResetInitiated(true);
      if (res.data.resetToken) {
        setResetToken(res.data.resetToken);
      }
      success('Reset Token Dispatched', 'Single-use reset token generated for your account.');
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Reset Failed', err.message);
      } else {
        toastError('Failed', 'Could not initiate PIN reset.');
      }
    } finally {
      setIsStartingReset(false);
    }
  };

  // Complete PIN Reset
  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken || resetNewPin.length !== 6 || resetNewPin !== resetConfirmPin || isCompletingReset) return;

    setIsCompletingReset(true);
    try {
      await api.security.completePinReset(resetToken, resetNewPin, resetConfirmPin);
      success('PIN Reset Complete', 'Your PIN was reset successfully. Please log in with your new PIN.');
      setResetToken('');
      setResetNewPin('');
      setResetConfirmPin('');
      setResetInitiated(false);
      await refreshUser();
    } catch (err: any) {
      if (err instanceof ApiClientError) {
        toastError('Reset Failed', err.message);
      } else {
        toastError('Failed', 'Could not complete PIN reset.');
      }
    } finally {
      setIsCompletingReset(false);
    }
  };

  return (
    <div className="container" style={{ padding: '2rem 1rem', maxWidth: '40rem', margin: '0 auto' }}>
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0, color: 'var(--foreground)' }}>
          Account & Security
        </h1>
        <p style={{ fontSize: '0.875rem', color: 'var(--muted-foreground)', marginTop: '0.25rem' }}>
          Manage your Google identity profile, transaction PIN, and session security
        </p>
      </div>

      <div style={{ marginBottom: '1.5rem' }}>
        <Tabs
          activeTab={activeTab}
          onChange={(tab) => setActiveTab(tab as any)}
          tabs={[
            { id: 'profile', label: 'Profile', icon: <UserIcon size={16} /> },
            { id: 'change-pin', label: 'Change PIN', icon: <LockIcon size={16} /> },
            { id: 'reset-pin', label: 'Reset PIN', icon: <ShieldIcon size={16} /> },
          ]}
        />
      </div>

      {/* ─── TAB: PROFILE ─── */}
      {activeTab === 'profile' && user && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <Card>
            <CardHeader>
              <CardTitle>Identity Details</CardTitle>
              <CardDescription>Verified Google OpenID Connect account information</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleUpdateName} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <Input
                  label="Display Name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />

                <Input
                  label="Email Address (Immutable)"
                  type="email"
                  value={user.email}
                  disabled
                  helperText="Email is bound to your verified Google account identity."
                />

                <div
                  style={{
                    padding: '0.875rem 1rem',
                    background: 'var(--secondary)',
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.375rem',
                    fontSize: '0.8125rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--muted-foreground)' }}>Account Status:</span>
                    <Badge variant="success" size="sm">{user.status}</Badge>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--muted-foreground)' }}>Member Since:</span>
                    <span>{new Date(user.createdAt).toLocaleDateString()}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--muted-foreground)' }}>User ID:</span>
                    <code>{user.id}</code>
                  </div>
                </div>

                <Button type="submit" isLoading={isUpdatingName} disabled={isUpdatingName}>
                  Save Changes
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Session Logout Box */}
          <Card>
            <CardHeader>
              <CardTitle style={{ color: 'var(--destructive)' }}>Session Management</CardTitle>
              <CardDescription>Revoke current session cookies and return to landing</CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="destructive" onClick={logout}>
                <LogOutIcon size={16} />
                <span>Log Out of Wallet</span>
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ─── TAB: CHANGE PIN ─── */}
      {activeTab === 'change-pin' && (
        <Card>
          <CardHeader>
            <CardTitle>Change 6-Digit Transaction PIN</CardTitle>
            <CardDescription>
              Requires your current PIN. Changing your PIN will increment your pin version and revoke all other active sessions for security.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleChangePin} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <Input
                label="Current 6-Digit PIN"
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
                autoFocus
              />

              <Input
                label="New 6-Digit PIN"
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />

              <Input
                label="Confirm New 6-Digit PIN"
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                value={confirmNewPin}
                onChange={(e) => setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />

              <Button
                type="submit"
                size="lg"
                isLoading={isChangingPin}
                disabled={
                  currentPin.length !== 6 ||
                  newPin.length !== 6 ||
                  newPin !== confirmNewPin ||
                  isChangingPin
                }
                style={{ width: '100%' }}
              >
                <LockIcon size={18} />
                <span>Update Transaction PIN</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* ─── TAB: RESET PIN ─── */}
      {activeTab === 'reset-pin' && (
        <Card>
          <CardHeader>
            <CardTitle>Reset Forgotten PIN</CardTitle>
            <CardDescription>
              Forgot your PIN? Initiate a secure single-use reset flow. All active sessions will be invalidated upon completion.
            </CardDescription>
          </CardHeader>
          <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {!resetInitiated ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <p style={{ fontSize: '0.875rem', color: 'var(--foreground)', lineHeight: 1.5 }}>
                  Click below to generate a single-use 10-minute reset token for <strong>{user?.email}</strong>.
                </p>
                <Button
                  onClick={handleStartReset}
                  isLoading={isStartingReset}
                  disabled={isStartingReset}
                >
                  <ShieldIcon size={18} />
                  <span>Initiate PIN Reset</span>
                </Button>
              </div>
            ) : (
              <form onSubmit={handleCompleteReset} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <Input
                  label="Reset Token"
                  type="text"
                  placeholder="Enter or paste token..."
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  required
                />

                <Input
                  label="New 6-Digit PIN"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  value={resetNewPin}
                  onChange={(e) => setResetNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />

                <Input
                  label="Confirm New PIN"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="••••••"
                  value={resetConfirmPin}
                  onChange={(e) => setResetConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />

                <Button
                  type="submit"
                  size="lg"
                  isLoading={isCompletingReset}
                  disabled={
                    !resetToken ||
                    resetNewPin.length !== 6 ||
                    resetNewPin !== resetConfirmPin ||
                    isCompletingReset
                  }
                  style={{ width: '100%' }}
                >
                  <span>Complete PIN Reset</span>
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

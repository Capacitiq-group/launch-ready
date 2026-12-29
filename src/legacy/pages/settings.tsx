import { pushSupported, subscribeToPush, unsubscribeFromPush } from '@/lib/push';
// Profile, notification preferences, member directory and sign-out.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from '@/legacy/router-compat';
import { LogOut, ShieldCheck, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useData } from '../lib/data';
import { removeObjects, storeAvatar } from '../lib/upload';
import { Avatar, Badge, Button, Card, ConfirmDialog, Field, Input, PageTitle, SectionTitle, Switch } from '../components/ui';
import type { Preferences } from '../lib/types';
import { errorMessage, longDate } from '../lib/utils';

export function SettingsPage() {
  const { signOut } = useAuth();
  const { me, members, preferences, updatePreferences } = useData();
  const navigate = useNavigate();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const doSignOut = async () => {
    setBusy(true);
    await signOut();
    navigate('/auth', { replace: true });
  };

  if (!me) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <PageTitle title="Settings" subtitle="Your profile, how you are notified, and who is in the space." />
      <ProfileCard />
      <NotificationsCard preferences={preferences} updatePreferences={updatePreferences} />
      <MembersCard members={members} />
      <InstallCard />
      <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h3 className="font-display text-xl font-semibold text-ink">Sign out</h3>
          <p className="text-sm text-muted">You can sign back in any time. Sessions on your other devices stay signed in.</p>
        </div>
        <Button variant="danger" className="bg-danger text-white hover:bg-danger/90" onClick={() => setSignOutOpen(true)}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </Card>
      <ConfirmDialog open={signOutOpen} onOpenChange={setSignOutOpen} title="Sign out?" description="You will need your email and password to come back." confirmLabel="Sign out" danger loading={busy} onConfirm={() => void doSignOut()} />
    </div>
  );
}

/* ---------------------------------------------------------------- Profile */

function ProfileCard() {
  const { me, reloadTable } = useData();
  const [name, setName] = useState(me?.display_name ?? '');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => setName(me?.display_name ?? ''), [me?.display_name]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!me || !name.trim()) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('members').update({ display_name: name.trim().slice(0, 40) }).eq('user_id', me.user_id);
      if (error) throw error;
      reloadTable('members');
      toast.success('Profile saved.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const changeAvatar = async (file: File) => {
    if (!me) return;
    setUploading(true);
    const previous = me.avatar_path;
    try {
      const path = await storeAvatar(file);
      const { error } = await supabase.from('members').update({ avatar_path: path }).eq('user_id', me.user_id);
      if (error) throw error;
      if (previous) await removeObjects([previous]).catch(() => undefined);
      reloadTable('members');
      toast.success('Profile picture updated.');
    } catch (err) {
      toast.error(errorMessage(err, 'Could not update the picture.'));
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    if (!me?.avatar_path) return;
    const previous = me.avatar_path;
    const { error } = await supabase.from('members').update({ avatar_path: null }).eq('user_id', me.user_id);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    await removeObjects([previous]).catch(() => undefined);
    reloadTable('members');
    toast.success('Profile picture removed.');
  };

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle title="Profile" subtitle="How the other two see you." />
      <form onSubmit={save} className="space-y-5">
        <div className="flex flex-wrap items-center gap-5">
          <Avatar member={me} size={80} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" loading={uploading} onClick={() => fileRef.current?.click()}>
              <Upload className="h-4 w-4" /> Change picture
            </Button>
            {me?.avatar_path ? (
              <Button type="button" variant="ghost" onClick={() => void removeAvatar()}>
                Remove
              </Button>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void changeAvatar(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>
        <Field label="Display name" htmlFor="display-name" hint="Up to 40 characters.">
          <Input id="display-name" value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} maxLength={40} />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" loading={saving} disabled={!name.trim() || name.trim() === me?.display_name}>
            Save profile
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ---------------------------------------------------------- Notifications */

const PREFS: { key: keyof Preferences; label: string; description: string }[] = [
  { key: 'notify_messages', label: 'New messages', description: 'Notify me when someone sends a message.' },
  { key: 'notify_replies', label: 'Replies', description: 'Notify me when someone replies to my message.' },
  { key: 'notify_reactions', label: 'Reactions', description: 'Notify me when someone reacts to my message.' },
  { key: 'notify_media', label: 'Photos & videos', description: 'Notify me when someone uploads a photo or video.' },
  { key: 'notify_albums', label: 'Albums', description: 'Notify me when someone adds to an album.' },
  { key: 'sound_enabled', label: 'Sounds', description: 'Play a soft chime when a new message arrives.' },
  { key: 'desktop_notifications', label: 'Device notifications', description: 'Show notifications from the browser or installed app, even when it is in the background.' },
];

function NotificationsCard({ preferences, updatePreferences }: { preferences: Preferences | null; updatePreferences: (patch: Partial<Preferences>) => Promise<void> }) {
  const set = async (key: keyof Preferences, value: boolean) => {
    if (key === 'desktop_notifications' && value && 'Notification' in window && Notification.permission === 'default') {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        toast.error('Browser permission was not granted. Allow notifications for this site in your browser settings.');
        return;
      }
    }
    try {
      await updatePreferences({ [key]: value } as Partial<Preferences>);
      toast.success('Preference saved.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle title="Notifications" subtitle="Choose what you are told about." />
      <ul className="divide-y divide-pink/50">
        {PREFS.map((pref) => (
          <li key={pref.key} className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="font-semibold text-ink">{pref.label}</p>
              <p className="text-sm text-muted">{pref.description}</p>
            </div>
            <Switch checked={Boolean(preferences ? preferences[pref.key] : pref.key !== 'desktop_notifications')} onCheckedChange={(v) => void set(pref.key, v)} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ---------------------------------------------------------------- Members */

function MembersCard({ members }: { members: { user_id: string; display_name: string; avatar_path: string | null; role: string; created_at: string }[] }) {
  const { me } = useData();
  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle title="Members" subtitle={`${members.length} of 3 seats filled. The space is limited to three people.`} />
      <ul className="space-y-3">
        {members.map((m) => (
          <li key={m.user_id} className="flex items-center gap-3">
            <Avatar member={m} size={44} />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-semibold text-ink">
                {m.display_name}
                {m.user_id === me?.user_id ? <Badge tone="lavender">You</Badge> : null}
                {m.role === 'admin' ? (
                  <Badge tone="rose">
                    <ShieldCheck className="h-3 w-3" /> Admin
                  </Badge>
                ) : null}
              </p>
              <p className="text-sm text-muted">Member since {longDate(m.created_at).split(' at ')[0]}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function InstallCard() {
  const [prompt, setPrompt] = useState<{ prompt: () => Promise<void> } | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setPrompt(e as Event & { prompt: () => Promise<void> });
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !('MSStream' in window);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const install = async () => {
    if (!prompt) return;
    await prompt.prompt();
    setPrompt(null);
    setInstalled(true);
  };
  return (
    <Card className="p-5 sm:p-6">
      <SectionTitle title="Install the app" subtitle="Add Our Little Space to your home screen for a full-screen, app-like experience." />
      {standalone || installed ? (
        <p className="text-sm text-ink">This app is installed on this device.</p>
      ) : prompt ? (
        <Button onClick={() => void install()}>Install</Button>
      ) : isIos ? (
        <p className="text-sm text-muted">On iPhone or iPad: tap the Share button in Safari and choose “Add to Home Screen”.</p>
      ) : (
        <p className="text-sm text-muted">Open the browser menu and choose “Install app” or “Add to Home Screen”.</p>
      )}
    </Card>
  );
}

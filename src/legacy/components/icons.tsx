// The app's own icons and picture emojis, hosted on Cloudinary.
const BASE = 'https://res.cloudinary.com/dewvhnks3/image/upload/';
const url = (name: string) => `${BASE}${name}.jpg`;

const icon = (name: string) =>
  function AppIcon({ className = '' }: { className?: string; strokeWidth?: number }) {
    return <img src={url(name)} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
  };

const imageIcon = (src: string) =>
  function AppImageIcon({ className = '' }: { className?: string; strokeWidth?: number }) {
    return <img src={src} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
  };

const CHAT_ICON = '/__l5e/assets-v1/0a03567d-0486-4d66-86ee-93c7d8304636/chat-icon.jpg';
const PLAY_ICON = '/__l5e/assets-v1/17e74450-4fad-44bb-b620-04db96434459/play-icon.jpg';
const PAUSE_ICON = '/__l5e/assets-v1/ad95a45e-b2e2-47b0-b369-bf1a67b932d2/pause-icon.jpg';

export const HomeIcon = icon('v1798612052/IMG-20261230-WA0023_1_cmobvo');
export const ChatIcon = imageIcon(CHAT_ICON);
export const PlayIcon = imageIcon(PLAY_ICON);
export const PauseIcon = imageIcon(PAUSE_ICON);
export const GoalsIcon = icon('v1798612053/IMG-20261230-WA0024_1_ylqz6e');
export const WishIcon = icon('v1798612053/IMG-20261230-WA0025_x9nurp');
export const CountdownIcon = icon('v1798612053/IMG-20261230-WA0026_1_j8jfwt');
export const SearchIcon = icon('v1798612052/IMG-20261230-WA0027_uugorv');
export const PrayerIcon = icon('v1798612477/IMG-20261230-WA0029_mpjhdn');
export const BellIcon = icon('v1798612477/IMG-20261230-WA0030_lwkpl7');
export const SettingsIcon = icon('v1798612477/IMG-20261230-WA0028_nvprw1');
export const MediaIcon = icon('v1798609255/IMG-20261230-WA0008_mevmlc');
export const EmojiIcon = icon('v1798611139/IMG-20261230-WA0021_yin2um');

export const STICKERS = [
  'v1798611141/IMG-20261230-WA0017_fgwe26',
  'v1798611140/IMG-20261230-WA0016_xlz7gd',
  'v1798611140/IMG-20261230-WA0013_bhslr5',
  'v1798611140/IMG-20261230-WA0015_jpzm91',
  'v1798611139/IMG-20261230-WA0014_eybe4r',
  'v1798611139/IMG-20261230-WA0012_uulfg2',
  'v1798612907/IMG-20261230-WA0040_xhyc5k',
  'v1798612906/IMG-20261230-WA0034_tpmqlc',
  'v1798612906/IMG-20261230-WA0032_i5wyma',
  'v1798612902/IMG-20261230-WA0036_onnlky',
  'v1798612901/IMG-20261230-WA0038_iwb9bj',
  'v1798612902/IMG-20261230-WA0039_grh1ti',
  'v1798612902/IMG-20261230-WA0037_iiqguj',
].map(url);

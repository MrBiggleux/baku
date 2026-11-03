// Icons a plugin may name (`ICON_NAMES` of the API), drawn with Baku's icon set.
import {
  Bug,
  Check,
  CircleAlert,
  Clock,
  File,
  Folder,
  GitBranch,
  GitPullRequest,
  Info,
  Link,
  MessageSquare,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Tag,
  Ticket,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { IconName } from '@baku/plugin-api';

const PLUGIN_ICONS: Record<IconName, LucideIcon> = {
  alert: CircleAlert,
  bug: Bug,
  check: Check,
  clock: Clock,
  comment: MessageSquare,
  file: File,
  folder: Folder,
  'git-branch': GitBranch,
  'git-pull-request': GitPullRequest,
  info: Info,
  issue: Ticket,
  link: Link,
  play: Play,
  refresh: RefreshCw,
  shield: ShieldAlert,
  sparkles: Sparkles,
  star: Star,
  tag: Tag,
  user: User,
  x: X,
};

/** The icon a plugin named, or nothing for an unknown name. */
export function PluginIcon({ name, size }: { name: string | undefined; size: number }) {
  if (!name || !Object.hasOwn(PLUGIN_ICONS, name)) return null;
  const Icon = PLUGIN_ICONS[name as IconName];
  return <Icon size={size} aria-hidden />;
}

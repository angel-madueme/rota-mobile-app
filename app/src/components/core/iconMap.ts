import React from 'react';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Plus,
  Clock,
  RotateCw,
  Users,
  Trash2,
  X,
  CircleCheck,
  Circle,
  TriangleAlert,
  CircleAlert,
  Info,
  Calendar,
  ArrowLeftRight,
  Banknote,
  Unlink,
  MailCheck,
  ArrowLeft,
  Moon,
  Sun,
  LogOut,
  Laptop,
  CalendarX,
  Filter,
  CalendarDays,
  BellRing,
  User,
  ChevronDown,
  ChevronUp,
  Check,
  Search,
} from 'lucide-react-native';

/**
 * Lucide icon component type.
 */
export type LucideIconComponent = React.ComponentType<{
  size?: number | string;
  color?: string;
  strokeWidth?: number | string;
  [key: string]: unknown;
}>;

/**
 * Semantic icon registry for Rota.
 * Maps semantic icon names (and legacy Material Symbols aliases)
 * to individual Lucide icon components.
 */
export const iconMap: Record<string, LucideIconComponent> = {
  // Canonical semantic names
  mail: Mail,
  lock: Lock,
  eye: Eye,
  'eye-off': EyeOff,
  plus: Plus,
  clock: Clock,
  refresh: RotateCw,
  users: Users,
  trash: Trash2,
  x: X,
  'check-circle': CircleCheck,
  circle: Circle,
  'alert-triangle': TriangleAlert,
  'alert-circle': CircleAlert,
  info: Info,
  calendar: Calendar,
  swap: ArrowLeftRight,
  banknote: Banknote,
  unlink: Unlink,
  'mail-check': MailCheck,
  'arrow-left': ArrowLeft,
  moon: Moon,
  sun: Sun,
  'log-out': LogOut,
  laptop: Laptop,
  'calendar-x': CalendarX,
  filter: Filter,
  Clock,
  ArrowLeftRight,
  'arrow-left-right': ArrowLeftRight,
  User,
  user: User,
  CalendarDays,
  'calendar-days': CalendarDays,
  BellRing,
  'bell-ring': BellRing,
  CircleCheck,
  CheckCircle: CircleCheck,
  check: Check,
  search: Search,
  'chevron-down': ChevronDown,
  'chevron-up': ChevronUp,
  arrow_drop_down: ChevronDown,
  arrow_drop_up: ChevronUp,

  // Material Symbols Outlined legacy aliases for backward compatibility
  visibility: Eye,
  visibility_off: EyeOff,
  add: Plus,
  schedule: Clock,
  group: Users,
  delete: Trash2,
  close: X,
  check_circle: CircleCheck,
  radio_button_unchecked: Circle,
  warning: TriangleAlert,
  error: CircleAlert,
  calendar_month: Calendar,
  swap_horiz: ArrowLeftRight,
  payments: Banknote,
  link_off: Unlink,
  'link-off': Unlink,
  mark_email_read: MailCheck,
  arrow_back: ArrowLeft,
  dark_mode: Moon,
  light_mode: Sun,
  logout: LogOut,
  devices: Laptop,
  event_busy: CalendarX,
  filter_list: Filter,
};

export type IconName = keyof typeof iconMap | string;

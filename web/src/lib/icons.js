// The only file that may import lucide-react (BUILD_PLAN.md 5.10).
// One icon per meaning. Screens import `Icon` and use Icon.Sync, never RefreshCw.
// Style: strokeWidth 2, 20 px in content, 24 px in the bottom nav. Icons sit next to text labels.
// To add an icon: add its row to the table in BUILD_PLAN.md 5.10 first, then add it here.
import {
  Route, House, ListChecks, CircleUser, HousePlus, UserPlus, Pencil, Check, UserMinus,
  DoorClosed, DoorOpen, Search, ListFilter, Printer, RefreshCw, Wifi, WifiOff, Smartphone,
  CircleCheck, TriangleAlert, CircleAlert, Info, Archive, ArchiveRestore, History, Users,
  MonitorSmartphone, ShieldOff, KeyRound, Download, LogOut, ChevronLeft, ChevronRight,
  EllipsisVertical, X, CircleHelp, Contact, LayoutGrid, PersonStanding, Baby, HeartPulse, Accessibility,
} from 'lucide-react';

export const Icon = Object.freeze({
  Home: LayoutGrid,
  Round: Route,
  Households: House,
  Residents: Contact,
  Lists: ListChecks,
  Me: CircleUser,
  AddHousehold: HousePlus,
  AddMember: UserPlus,
  Edit: Pencil,
  NoChange: Check,
  LeftHousehold: UserMinus,
  NotHome: DoorClosed,
  Visited: DoorOpen,
  Search,
  Filter: ListFilter,
  Print: Printer,
  Sync: RefreshCw,
  Online: Wifi,
  Offline: WifiOff,
  SavedOnPhone: Smartphone,
  Synced: CircleCheck,
  NeedsCheck: TriangleAlert,
  Error: CircleAlert,
  Info,
  Archive,
  Restore: ArchiveRestore,
  History,
  Users,
  Devices: MonitorSmartphone,
  RevokeDevice: ShieldOff,
  Password: KeyRound,
  Install: Download,
  LogOut,
  Back: ChevronLeft,
  Next: ChevronRight,
  More: EllipsisVertical,
  Close: X,
  Help: CircleHelp,
  Senior: PersonStanding,
  UnderFive: Baby,
  Pregnant: HeartPulse,
  Disability: Accessibility,
});

/** Default props for every icon: 20 px, stroke 2. Pass size={24} in the bottom nav. */
export const ICON_PROPS = Object.freeze({ size: 20, strokeWidth: 2, 'aria-hidden': true });

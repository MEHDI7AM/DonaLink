import {
  AlertTriangle, ArrowLeft, ArrowRight, Armchair, Ban, Bell, BookmarkCheck, Bookmark, Building, Building2, CalendarCheck, CalendarClock,
  CalendarDays, Camera, ChartColumn, Check, CircleCheck, ChevronDown, ChevronLeft, ChevronRight, Clock, Columns2, Download, Eye, EyeOff,
  FileText, Filter, Flag, Gift, GraduationCap, Globe, Hammer, Handshake, HandHeart, Heart, HeartHandshake, HeartPulse, Hospital, Hotel,
  House, ImagePlus, Inbox, Info, Landmark, Laptop, Leaf, LayoutDashboard, LayoutGrid, List, ListChecks, LoaderCircle, Lock, LogOut, Mail,
  Map as MapIcon, MapPin, Menu, MessageSquare, Minus, Package, Pencil, Phone, Plus, CirclePlus, Recycle, Refrigerator, RefreshCw, Search,
  Send, Settings, ShieldCheck, Shirt, SlidersHorizontal, Sparkles, Star, Tag, Trash2, Truck, Undo2, Upload, User, UserRound, Users,
  Warehouse, X,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  alert: AlertTriangle, "arrow-left": ArrowLeft, "arrow-right": ArrowRight, armchair: Armchair, ban: Ban, bell: Bell,
  bookmark: Bookmark, "bookmark-check": BookmarkCheck, building: Building, "building-2": Building2,
  "calendar-check": CalendarCheck, "calendar-clock": CalendarClock, calendar: CalendarDays, camera: Camera, chart: ChartColumn,
  check: Check, "check-circle": CircleCheck, "chevron-down": ChevronDown, "chevron-left": ChevronLeft, "chevron-right": ChevronRight,
  clock: Clock, columns: Columns2, download: Download, eye: Eye, "eye-off": EyeOff, file: FileText, filter: Filter, flag: Flag, gift: Gift,
  "graduation-cap": GraduationCap, globe: Globe, hammer: Hammer, handshake: Handshake, "hand-heart": HandHeart, heart: Heart,
  "heart-handshake": HeartHandshake, "heart-pulse": HeartPulse, hospital: Hospital, hotel: Hotel, home: House, "image-plus": ImagePlus,
  inbox: Inbox, info: Info, landmark: Landmark, laptop: Laptop, leaf: Leaf, dashboard: LayoutDashboard, grid: LayoutGrid, list: List,
  "list-checks": ListChecks, loader: LoaderCircle, lock: Lock, logout: LogOut, mail: Mail, map: MapIcon, "map-pin": MapPin, menu: Menu,
  message: MessageSquare, minus: Minus, package: Package, pencil: Pencil, phone: Phone, plus: Plus, "plus-circle": CirclePlus,
  recycle: Recycle, refrigerator: Refrigerator, refresh: RefreshCw, search: Search, send: Send, settings: Settings,
  "shield-check": ShieldCheck, shirt: Shirt, sliders: SlidersHorizontal, sparkles: Sparkles, star: Star, tag: Tag, trash: Trash2,
  truck: Truck, undo: Undo2, upload: Upload, user: User, "user-round": UserRound, users: Users, warehouse: Warehouse, x: X,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "size-5", ...rest }: { name: string; className?: string } & React.SVGAttributes<SVGSVGElement>) {
  const Cmp: LucideIcon = (ICONS as Record<string, LucideIcon>)[name] ?? Package;
  return <Cmp className={className} aria-hidden="true" {...rest} />;
}

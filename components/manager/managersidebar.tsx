// "use client";

// import Link from "next/link";
// import { usePathname } from "next/navigation";

// import {
//   Home,
//   FolderKanban,
//   ListTodo,
//   LayoutGrid,
//   MessageCircle,
//   CalendarDays,
//   Users,
//   Settings,
//   ArrowLeft,
//   ShieldCheck,
//   GitCompareArrows,
//   LogOut,
// } from "lucide-react";

// import { managerLogout } from "@/app/manager/actions/logout";
// const sidebarItems = [
//   { label: "Home", href: "/manager", icon: Home },
//   { label: "Projects", href: "/manager/projects", icon: FolderKanban },
//   { label: "My Tasks", href: "/manager/tasks", icon: ListTodo },
//   { label: "Kanban Desk", href: "/manager/kanban", icon: LayoutGrid },
//   { label: "Message", href: "/manager/messages", icon: MessageCircle },
//   { label: "Calendar", href: "/manager/calendar", icon: CalendarDays },
//   {
//     label: "Attendance & Timesheet",
//     href: "/manager/attendance-timesheet",
//     icon: GitCompareArrows,
//   },
// ];

// export default function ManagerSidebar() {
//   const pathname = usePathname();

//   const isActive = (href: string) => {
//     if (href === "/manager") {
//       return pathname === "/manager";
//     }

//     return pathname === href || pathname.startsWith(`${href}/`);
//   };

//   return (
//     <aside className="sticky top-0 hidden h-screen w-[245px] shrink-0 flex-col overflow-y-auto bg-[#0f172a] px-4 py-6 text-white lg:flex">

//       {/* LOGO */}
//       <Link
//         href="/manager"
//         className="mb-9 flex items-center gap-3 px-2"
//       >
//         <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-sm font-extrabold text-purple-700">
//           TS
//         </div>

//         <div>
//           <h2 className="text-base font-bold text-white">
//             Teens Software
//           </h2>

//           <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
//             Manager Portal
//           </p>
//         </div>
//       </Link>

//       {/* SEARCH */}
//       <div className="mb-7 flex items-center gap-3 rounded-xl border border-slate-700 bg-[#172238] px-3 py-3">
//         <span className="text-slate-400">⌕</span>

//         <input
//           type="text"
//           placeholder="Search"
//           className="w-full bg-transparent text-sm text-white outline-none placeholder:text-slate-400"
//         />
//       </div>

//       {/* MAIN MENU */}
//       <p className="mb-3 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
//         Main Menu
//       </p>

//       <nav className="space-y-1.5">
//         {sidebarItems.map((item) => {
//           const Icon = item.icon;
//           const active = isActive(item.href);

//           return (
//             <Link
//               key={item.href}
//               href={item.href}
//               aria-current={active ? "page" : undefined}
//               className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-all duration-200 ${
//                 active
//                   ? "bg-[#5538f5] font-semibold text-white shadow-lg shadow-purple-900/30"
//                   : "text-slate-300 hover:bg-[#1e293b] hover:text-white"
//               }`}
//             >
//               <Icon className="h-[18px] w-[18px] shrink-0" />

//               <span>{item.label}</span>
//             </Link>
//           );
//         })}
//       </nav>

//       {/* OTHERS */}
//       <p className="mb-3 mt-9 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
//         Others
//       </p>

//       {/* TEAM MEMBERS */}
//       <Link
//         href="/manager/team"
//         aria-current={
//           isActive("/manager/team") ? "page" : undefined
//         }
//         className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${
//           isActive("/manager/team")
//             ? "bg-[#5538f5] font-semibold text-white"
//             : "text-slate-300 hover:bg-[#1e293b] hover:text-white"
//         }`}
//       >
//         <Users className="h-[18px] w-[18px] shrink-0" />
//         Team Members
//       </Link>

//       {/* ACCOUNT SETTINGS */}
//       <Link
//         href="/manager/settings"
//         aria-current={
//           isActive("/manager/settings") ? "page" : undefined
//         }
//         className={`mt-1 flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${
//           isActive("/manager/settings")
//             ? "bg-[#5538f5] font-semibold text-white"
//             : "text-slate-300 hover:bg-[#1e293b] hover:text-white"
//         }`}
//       >
//         <Settings className="h-[18px] w-[18px] shrink-0" />
//         Account Settings
//       </Link>

//       {/* BOTTOM */}
//       <div className="mt-auto border-t border-slate-700 pt-5">

//         {/* SWITCH WORKSPACE */}
//         <Link
//           href="/workspace"
//           className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-slate-300 transition hover:bg-[#1e293b] hover:text-white"
//         >
//           <ArrowLeft className="h-[18px] w-[18px] shrink-0" />
//           Switch Workspace
//         </Link>

//         {/* LOGOUT */}
//         <form action={managerLogout}>
//           <button
//             type="submit"
//             className="mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-red-400 transition hover:bg-red-500/10 hover:text-red-300"
//           >
//             <LogOut className="h-[18px] w-[18px] shrink-0" />
//             Logout
//           </button>
//         </form>

//         {/* MANAGER VERIFIED */}
//         <div className="mt-4 flex items-center gap-2 px-3 text-[10px] text-emerald-400">
//           <ShieldCheck className="h-4 w-4" />
//           Manager access verified
//         </div>
//       </div>
//     </aside>
//   );
// }
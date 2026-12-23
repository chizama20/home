"use client";

import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type ResidentTab = "living" | "register";

interface ResidentTabsProps {
  value: ResidentTab;
  onValueChange: (tab: ResidentTab) => void;
  living: ReactNode;
  register: ReactNode;
}

// Admins: who lives here now, and the home's register (every stay, moved
// out included). Staff see only the list, without tabs. Tab state stays in
// the component: the Residents page has no URL state but ?view=resident.
export const ResidentTabs = ({ value, onValueChange, living, register }: ResidentTabsProps) => (
  <Tabs value={value} onValueChange={(next) => onValueChange(next as ResidentTab)}>
    <TabsList className="w-full sm:w-fit">
      <TabsTrigger value="living" className="h-11 flex-auto sm:flex-none md:h-8">
        Living here
      </TabsTrigger>
      <TabsTrigger value="register" className="h-11 flex-auto sm:flex-none md:h-8">
        Register
      </TabsTrigger>
    </TabsList>
    <TabsContent value="living" className="mt-4">
      {living}
    </TabsContent>
    <TabsContent value="register" className="mt-4">
      {register}
    </TabsContent>
  </Tabs>
);

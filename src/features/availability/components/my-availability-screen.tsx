"use client";

import { useMyAvailability } from "../api/use-my-availability";
import { AvailabilityEditor, AvailabilitySkeleton } from "./availability-editor";

// My availability: the hours the signed-in member is usually free to work,
// for every member. No approval; admins see it when they build the week.
export const MyAvailabilityScreen = () => {
  const { data } = useMyAvailability();
  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-muted-foreground">
        When you&apos;re usually free to work. Admins see this when they build the schedule.
      </p>
      {data === undefined ? (
        <AvailabilitySkeleton label="Loading your hours" />
      ) : (
        <AvailabilityEditor data={data} who={null} idPrefix="my-availability" />
      )}
    </div>
  );
};

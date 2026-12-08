import React from "react";
import { Composition } from "remotion";
import { ClubRosterDemo, DEMO_DURATION_FRAMES, DEMO_FPS } from "./ClubRosterDemo";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="ClubRosterDemo"
      component={ClubRosterDemo}
      durationInFrames={DEMO_DURATION_FRAMES}
      fps={DEMO_FPS}
      width={1920}
      height={1080}
    />
  );
};

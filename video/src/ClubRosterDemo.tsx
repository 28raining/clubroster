import React from "react";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { HookScene } from "./scenes/HookScene";
import { CalendarScene } from "./scenes/CalendarScene";
import { CoachScene } from "./scenes/CoachScene";
import { AdminScene } from "./scenes/AdminScene";
import { DeployScene } from "./scenes/DeployScene";
import { OutroScene } from "./scenes/OutroScene";

export const DEMO_FPS = 30;
const TRANSITION_FRAMES = 15;

// 6 scenes minus 5 overlapping 15-frame fade transitions = 1140 frames (38.0s at 30fps)
export const DEMO_DURATION_FRAMES = 135 + 225 + 210 + 240 + 195 + 210 - 5 * TRANSITION_FRAMES;

export const ClubRosterDemo: React.FC = () => {
  return (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={135}>
        <HookScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={225}>
        <CalendarScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={210}>
        <CoachScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={240}>
        <AdminScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={195}>
        <DeployScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={210}>
        <OutroScene />
      </TransitionSeries.Sequence>
    </TransitionSeries>
  );
};

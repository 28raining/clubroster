import React from "react";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { HookScene } from "./scenes/HookScene";
import { CalendarScene } from "./scenes/CalendarScene";
import { CoachScene } from "./scenes/CoachScene";
import { AdminScene } from "./scenes/AdminScene";
import { McpScene } from "./scenes/McpScene";
import { DeployScene } from "./scenes/DeployScene";
import { OutroScene } from "./scenes/OutroScene";

export const DEMO_FPS = 30;
const TRANSITION_FRAMES = 15;

// 7 scenes minus 6 overlapping 15-frame fade transitions = 1280 frames (~42.7s at 30fps)
export const DEMO_DURATION_FRAMES =
  130 + 210 + 190 + 200 + 330 + 165 + 145 - 6 * TRANSITION_FRAMES;

export const ClubRosterDemo: React.FC = () => {
  return (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={130}>
        <HookScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={210}>
        <CalendarScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={190}>
        <CoachScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={200}>
        <AdminScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={330}>
        <McpScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={165}>
        <DeployScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={145}>
        <OutroScene />
      </TransitionSeries.Sequence>
    </TransitionSeries>
  );
};

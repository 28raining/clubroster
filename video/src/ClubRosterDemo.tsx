import React from "react";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { HookScene } from "./scenes/HookScene";
import { BuildingBlocksScene } from "./scenes/BuildingBlocksScene";
import { CalendarScene } from "./scenes/CalendarScene";
import { CoachScene } from "./scenes/CoachScene";
import { AdminScene } from "./scenes/AdminScene";
import { McpScene } from "./scenes/McpScene";
import { DeployScene } from "./scenes/DeployScene";
import { OutroScene } from "./scenes/OutroScene";

export const DEMO_FPS = 30;
const TRANSITION_FRAMES = 15;

// 8 scenes minus 7 overlapping 15-frame fade transitions = 1485 frames (49.5s at 30fps)
export const DEMO_DURATION_FRAMES =
  120 + 180 + 250 + 205 + 195 + 325 + 170 + 145 - 7 * TRANSITION_FRAMES;

export const ClubRosterDemo: React.FC = () => {
  return (
    <TransitionSeries>
      <TransitionSeries.Sequence durationInFrames={120}>
        <HookScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={180}>
        <BuildingBlocksScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={250}>
        <CalendarScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={205}>
        <CoachScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={195}>
        <AdminScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={325}>
        <McpScene />
      </TransitionSeries.Sequence>
      <TransitionSeries.Transition
        presentation={fade()}
        timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
      />
      <TransitionSeries.Sequence durationInFrames={170}>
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

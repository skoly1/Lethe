import React from "react";
import { Composition } from "remotion";
import { DURATION_IN_FRAMES, LetheBuildWeek } from "./LetheBuildWeek";

export const RemotionRoot: React.FC = () => (
  <Composition
    component={LetheBuildWeek}
    durationInFrames={DURATION_IN_FRAMES}
    fps={30}
    height={1080}
    id="LetheBuildWeek"
    width={1920}
  />
);

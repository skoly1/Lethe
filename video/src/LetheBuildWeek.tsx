import React, { type ReactNode } from "react";
import { Audio } from "@remotion/media";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const TRANSITION = 15;
const SCENE_FRAMES = [480, 480, 600, 780, 480, 420, 540, 400] as const;
export const DURATION_IN_FRAMES = SCENE_FRAMES.reduce((sum, frames) => sum + frames, 0)
  - TRANSITION * (SCENE_FRAMES.length - 1);

const COLORS = {
  background: "#07100e",
  panel: "#0c1714",
  panelRaised: "#12201c",
  text: "#edf3ef",
  muted: "rgba(237,243,239,0.62)",
  faint: "rgba(237,243,239,0.12)",
  accent: "#9dbdaf",
  accentSoft: "rgba(157,189,175,0.13)",
};

const FONT = "Georgia, 'Times New Roman', serif";

const fadeUp = (frame: number, delay = 0, duration = 22) => ({
  opacity: interpolate(frame - delay, [0, duration], [0, 1], {
    easing: Easing.out(Easing.quad),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  }),
  transform: `translateY(${interpolate(frame - delay, [0, duration], [24, 0], {
    easing: Easing.out(Easing.quad),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })}px)`,
});

const Scene: React.FC<{ children: ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ backgroundColor: COLORS.background, color: COLORS.text, fontFamily: FONT }}>
    {children}
  </AbsoluteFill>
);

const Eyebrow: React.FC<{ children: ReactNode }> = ({ children }) => (
  <div style={{ color: COLORS.accent, fontSize: 22, letterSpacing: 5, textTransform: "uppercase" }}>
    {children}
  </div>
);

const Caption: React.FC<{ children: ReactNode }> = ({ children }) => (
  <div
    style={{
      backgroundColor: "rgba(7,16,14,0.9)",
      border: `1px solid ${COLORS.faint}`,
      borderRadius: 18,
      bottom: 38,
      color: COLORS.text,
      fontSize: 28,
      left: "50%",
      lineHeight: 1.35,
      maxWidth: 1500,
      padding: "18px 30px",
      position: "absolute",
      textAlign: "center",
      transform: "translateX(-50%)",
      width: "max-content",
      zIndex: 20,
    }}
  >
    {children}
  </div>
);

const BrowserFrame: React.FC<{ children: ReactNode; label: string; width?: number }> = ({
  children,
  label,
  width = 1250,
}) => (
  <div
    style={{
      backgroundColor: COLORS.panel,
      border: `1px solid ${COLORS.faint}`,
      borderRadius: 22,
      boxShadow: "0 50px 120px rgba(0,0,0,0.46)",
      overflow: "hidden",
      width,
    }}
  >
    <div
      style={{
        alignItems: "center",
        backgroundColor: COLORS.panelRaised,
        display: "flex",
        gap: 12,
        height: 58,
        padding: "0 22px",
      }}
    >
      {[0, 1, 2].map((dot) => (
        <span
          key={dot}
          style={{
            backgroundColor: dot === 0 ? COLORS.accent : COLORS.faint,
            borderRadius: "50%",
            height: 11,
            width: 11,
          }}
        />
      ))}
      <div
        style={{
          backgroundColor: COLORS.background,
          borderRadius: 10,
          color: COLORS.muted,
          fontSize: 18,
          marginLeft: 10,
          padding: "8px 24px",
          textAlign: "center",
          width: "100%",
        }}
      >
        {label}
      </div>
    </div>
    {children}
  </div>
);

const Screenshot: React.FC<{ src: string; label: string; width?: number }> = ({ src, label, width }) => (
  <BrowserFrame label={label} width={width}>
    <Img src={staticFile(src)} style={{ display: "block", height: "auto", width: "100%" }} />
  </BrowserFrame>
);

const RevealScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const entrance = spring({ frame: frame - 5, fps, config: { damping: 22, stiffness: 75 } });
  const imageScale = interpolate(frame, [0, 480], [1.04, 1.0], { extrapolateRight: "clamp" });

  return (
    <Scene>
      <div style={{ display: "flex", height: "100%" }}>
        <div
          style={{
            alignItems: "flex-start",
            display: "flex",
            flex: 1,
            flexDirection: "column",
            justifyContent: "center",
            padding: "0 120px",
          }}
        >
          <div style={{ opacity: entrance, transform: `translateY(${interpolate(entrance, [0, 1], [36, 0])}px)` }}>
            <Eyebrow>OpenAI Build Week</Eyebrow>
            <h1 style={{ fontSize: 150, fontWeight: 400, letterSpacing: -7, margin: "36px 0 18px" }}>Lethe</h1>
            <p style={{ color: COLORS.muted, fontSize: 44, lineHeight: 1.35, margin: 0, maxWidth: 690 }}>
              A private AI journal for becoming.
            </p>
          </div>
        </div>
        <div style={{ borderLeft: `1px solid ${COLORS.faint}`, overflow: "hidden", position: "relative", width: 760 }}>
          <Img
            src={staticFile("listening.jpg")}
            style={{ height: "100%", objectFit: "cover", opacity: 0.78, transform: `scale(${imageScale})`, width: "100%" }}
          />
        </div>
      </div>
      <Caption>Inspired by the Greek river of forgetting—not to erase the past, but to loosen its hold.</Caption>
    </Scene>
  );
};

const ConceptScene: React.FC = () => {
  const frame = useCurrentFrame();
  const ideas = ["Log the moment", "Keep the lesson", "Release the old rule"];

  return (
    <Scene>
      <AbsoluteFill style={{ alignItems: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ ...fadeUp(frame, 0), textAlign: "center" }}>
          <Eyebrow>A companion for everyday life</Eyebrow>
          <h2 style={{ fontSize: 76, fontWeight: 400, letterSpacing: -3, lineHeight: 1.12, margin: "30px auto 70px", maxWidth: 1280 }}>
            Learn from what happened.<br />Do not let it decide forever.
          </h2>
        </div>
        <div style={{ display: "flex", gap: 28 }}>
          {ideas.map((idea, index) => (
            <div
              key={idea}
              style={{
                ...fadeUp(frame, 35 + index * 18),
                backgroundColor: index === 1 ? COLORS.accentSoft : COLORS.panel,
                border: `1px solid ${index === 1 ? COLORS.accent : COLORS.faint}`,
                borderRadius: 20,
                color: index === 1 ? COLORS.text : COLORS.muted,
                fontSize: 31,
                minWidth: 390,
                padding: "34px 44px",
                textAlign: "center",
              }}
            >
              <span style={{ color: COLORS.accent, display: "block", fontSize: 18, letterSpacing: 3, marginBottom: 14 }}>0{index + 1}</span>
              {idea}
            </div>
          ))}
        </div>
      </AbsoluteFill>
      <Caption>Not another diary. Not another disconnected chatbot. A visible, revisable memory relationship.</Caption>
    </Scene>
  );
};

const JournalScene: React.FC = () => {
  const frame = useCurrentFrame();
  const portraitMix = interpolate(frame, [250, 350], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <Scene>
      <div style={{ alignItems: "center", display: "flex", gap: 80, height: "100%", padding: "0 90px 20px" }}>
        <div style={{ ...fadeUp(frame, 0), flex: 1 }}>
          <Eyebrow>Journal privately</Eyebrow>
          <h2 style={{ fontSize: 68, fontWeight: 400, letterSpacing: -2, lineHeight: 1.1, margin: "28px 0" }}>Lethe looks away.</h2>
          <p style={{ color: COLORS.muted, fontSize: 30, lineHeight: 1.55, margin: 0, maxWidth: 520 }}>
            A reflection may offer one small experiment. A lasting pattern is kept only with explicit consent.
          </p>
          <div style={{ height: 250, marginTop: 42, overflow: "hidden", position: "relative", width: 360 }}>
            <Img src={staticFile("withdrawn.jpg")} style={{ height: "100%", objectFit: "cover", opacity: 1 - portraitMix, position: "absolute", width: "100%" }} />
            <Img src={staticFile("listening.jpg")} style={{ height: "100%", objectFit: "cover", opacity: portraitMix * 0.18, position: "absolute", width: "100%" }} />
          </div>
        </div>
        <div style={{ ...fadeUp(frame, 25), transform: `${fadeUp(frame, 25).transform} scale(0.94)` }}>
          <Screenshot label="localhost · sample journal" src="01-journal.png" width={1280} />
        </div>
      </div>
      <Caption>The journal belongs to the user. Reflection begins only after the moment is saved.</Caption>
    </Scene>
  );
};

const BrainScene: React.FC = () => {
  const frame = useCurrentFrame();
  const showRecall = interpolate(frame, [350, 430], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const chips = ["Relevant moments", "Approved patterns", "Past advice", "Model receipt"];

  return (
    <Scene>
      <div style={{ alignItems: "center", display: "flex", gap: 70, height: "100%", padding: "0 80px 30px" }}>
        <div style={{ position: "relative", width: 1210 }}>
          <div style={{ opacity: 1 - showRecall, transform: `translateX(${showRecall * -30}px)` }}>
            <Screenshot label="Ask Lethe · recall on" src="02-ask-lethe.png" width={1210} />
          </div>
          <div style={{ left: 0, opacity: showRecall, position: "absolute", top: 0, transform: `translateX(${(1 - showRecall) * 30}px)` }}>
            <Screenshot label="What Lethe can recall" src="03-recall.png" width={1210} />
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div style={fadeUp(frame, 0)}>
            <Eyebrow>The whole-user Brain</Eyebrow>
            <h2 style={{ fontSize: 64, fontWeight: 400, letterSpacing: -2, lineHeight: 1.12, margin: "26px 0" }}>Bounded context.<br />Visible provenance.</h2>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 40 }}>
            {chips.map((chip, index) => (
              <div
                key={chip}
                style={{
                  ...fadeUp(frame, 30 + index * 16),
                  alignItems: "center",
                  backgroundColor: index === 3 ? COLORS.accentSoft : COLORS.panel,
                  border: `1px solid ${index === 3 ? COLORS.accent : COLORS.faint}`,
                  borderRadius: 14,
                  color: index === 3 ? COLORS.text : COLORS.muted,
                  display: "flex",
                  fontSize: 25,
                  gap: 18,
                  padding: "20px 24px",
                }}
              >
                <span style={{ backgroundColor: COLORS.accent, borderRadius: "50%", height: 9, width: 9 }} />
                {chip}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Caption>Every answer shows what was recalled, what was considered, and which model shaped the response.</Caption>
    </Scene>
  );
};

const PerspectiveScene: React.FC = () => {
  const frame = useCurrentFrame();
  const lineProgress = interpolate(frame, [45, 105], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const cards = [
    { title: "Mnemosyne remembers", body: "Answer with the approved pattern in context." },
    { title: "Lethe releases", body: "Answer once without letting that pattern lead." },
  ];

  return (
    <Scene>
      <AbsoluteFill style={{ alignItems: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ ...fadeUp(frame, 0), textAlign: "center" }}>
          <Eyebrow>A controlled perspective check</Eyebrow>
          <h2 style={{ fontSize: 72, fontWeight: 400, letterSpacing: -3, margin: "26px 0 70px" }}>Release without erasing.</h2>
        </div>
        <div style={{ display: "flex", gap: 90, position: "relative" }}>
          <div style={{ backgroundColor: COLORS.accent, height: 2, left: "50%", opacity: 0.55, position: "absolute", top: "50%", transform: `translateX(-50%) scaleX(${lineProgress})`, width: 120 }} />
          {cards.map((card, index) => (
            <div
              key={card.title}
              style={{
                ...fadeUp(frame, 28 + index * 18),
                backgroundColor: index === 1 ? COLORS.accentSoft : COLORS.panel,
                border: `1px solid ${index === 1 ? COLORS.accent : COLORS.faint}`,
                borderRadius: 24,
                minHeight: 240,
                padding: "52px 56px",
                width: 610,
              }}
            >
              <span style={{ color: COLORS.accent, fontSize: 19, letterSpacing: 4 }}>0{index + 1}</span>
              <h3 style={{ fontSize: 43, fontWeight: 400, margin: "22px 0 18px" }}>{card.title}</h3>
              <p style={{ color: COLORS.muted, fontSize: 27, lineHeight: 1.5, margin: 0 }}>{card.body}</p>
            </div>
          ))}
        </div>
      </AbsoluteFill>
      <Caption>If the recommendation changes, the user can see which memory was holding influence.</Caption>
    </Scene>
  );
};

const ArchitectureScene: React.FC = () => {
  const frame = useCurrentFrame();
  const nodes = ["Browser", "Loopback Codex", "User's Supabase"];

  return (
    <Scene>
      <AbsoluteFill style={{ alignItems: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <div style={{ ...fadeUp(frame, 0), textAlign: "center" }}>
          <Eyebrow>Local-first and open source</Eyebrow>
          <h2 style={{ fontSize: 68, fontWeight: 400, letterSpacing: -2, margin: "24px 0 74px" }}>The user owns both sides of the boundary.</h2>
        </div>
        <div style={{ alignItems: "center", display: "flex", gap: 42 }}>
          {nodes.map((node, index) => (
            <React.Fragment key={node}>
              <div
                style={{
                  ...fadeUp(frame, 35 + index * 20),
                  backgroundColor: index === 1 ? COLORS.accentSoft : COLORS.panel,
                  border: `1px solid ${index === 1 ? COLORS.accent : COLORS.faint}`,
                  borderRadius: 20,
                  fontSize: 31,
                  minWidth: 360,
                  padding: "46px 36px",
                  textAlign: "center",
                }}
              >
                {node}
                <small style={{ color: COLORS.muted, display: "block", fontSize: 20, marginTop: 14 }}>
                  {index === 0 ? "No OAuth tokens" : index === 1 ? "Tools disabled" : "RLS protected"}
                </small>
              </div>
              {index < nodes.length - 1 && (
                <div style={{ color: COLORS.accent, fontSize: 44, opacity: interpolate(frame, [70 + index * 20, 100 + index * 20], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>→</div>
              )}
            </React.Fragment>
          ))}
        </div>
      </AbsoluteFill>
      <Caption>Journal data stays in the owner’s Supabase project. ChatGPT credentials stay on the owner’s computer.</Caption>
    </Scene>
  );
};

const CodexScene: React.FC = () => {
  const frame = useCurrentFrame();
  const steps = ["Mythology research", "Product and UX", "Supabase + RLS", "Brain retrieval", "Playwright E2E", "Design polish"];

  return (
    <Scene>
      <div style={{ display: "flex", gap: 100, height: "100%", padding: "120px 110px" }}>
        <div style={{ flex: 1, paddingTop: 60 }}>
          <div style={fadeUp(frame, 0)}>
            <Eyebrow>Built with Codex</Eyebrow>
            <h2 style={{ fontSize: 76, fontWeight: 400, letterSpacing: -3, lineHeight: 1.08, margin: "28px 0" }}>From a blank folder<br />to a tested product.</h2>
            <p style={{ color: COLORS.muted, fontSize: 29, lineHeight: 1.55, maxWidth: 690 }}>
              Codex was the engineering collaborator through ideation, implementation, debugging, design and verification.
            </p>
          </div>
        </div>
        <div style={{ display: "grid", flex: 1, gap: 18, gridTemplateColumns: "1fr 1fr", paddingTop: 40 }}>
          {steps.map((step, index) => (
            <div
              key={step}
              style={{
                ...fadeUp(frame, 24 + index * 14),
                backgroundColor: index === 4 ? COLORS.accentSoft : COLORS.panel,
                border: `1px solid ${index === 4 ? COLORS.accent : COLORS.faint}`,
                borderRadius: 18,
                fontSize: 27,
                padding: "34px 32px",
              }}
            >
              <span style={{ color: COLORS.accent, display: "block", fontSize: 17, letterSpacing: 3, marginBottom: 12 }}>0{index + 1}</span>
              {step}
            </div>
          ))}
        </div>
      </div>
      <Caption>Codex kept the creative loop intact: idea → working feature → verified behavior.</Caption>
    </Scene>
  );
};

const FinalScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const seal = spring({ frame: frame - 18, fps, config: { damping: 22, stiffness: 72 } });

  return (
    <Scene>
      <AbsoluteFill style={{ alignItems: "center", display: "flex", flexDirection: "column", justifyContent: "center", textAlign: "center" }}>
        <div style={{ opacity: seal, transform: `scale(${interpolate(seal, [0, 1], [0.96, 1])})` }}>
          <Eyebrow>Codex + GPT-5.6 + Supabase</Eyebrow>
          <h2 style={{ fontSize: 112, fontWeight: 400, letterSpacing: -5, margin: "34px 0 20px" }}>Lethe</h2>
          <p style={{ color: COLORS.text, fontSize: 42, lineHeight: 1.35, margin: "0 auto", maxWidth: 1100 }}>
            Keep the lesson.<br />Outgrow the memory.
          </p>
          <div
            style={{
              backgroundColor: COLORS.accentSoft,
              border: `1px solid ${COLORS.accent}`,
              borderRadius: 999,
              color: COLORS.text,
              display: "inline-block",
              fontSize: 27,
              marginTop: 58,
              padding: "20px 42px",
            }}
          >
            github.com/skoly1/Lethe
          </div>
        </div>
      </AbsoluteFill>
      <Caption>Both live AI paths default to GPT-5.6, with the selected model recorded for provenance.</Caption>
    </Scene>
  );
};

const scenes = [
  <RevealScene key="reveal" />,
  <ConceptScene key="concept" />,
  <JournalScene key="journal" />,
  <BrainScene key="brain" />,
  <PerspectiveScene key="perspective" />,
  <ArchitectureScene key="architecture" />,
  <CodexScene key="codex" />,
  <FinalScene key="final" />,
];

export const LetheBuildWeek: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.background }}>
    <Audio src={staticFile("narration.mp3")} volume={1} />
    <TransitionSeries>
      {scenes.map((scene, index) => (
        <React.Fragment key={`scene-${index}`}>
          <TransitionSeries.Sequence durationInFrames={SCENE_FRAMES[index]}>
            {scene}
          </TransitionSeries.Sequence>
          {index < scenes.length - 1 && (
            <TransitionSeries.Transition
              presentation={fade()}
              timing={linearTiming({ durationInFrames: TRANSITION })}
            />
          )}
        </React.Fragment>
      ))}
    </TransitionSeries>
  </AbsoluteFill>
);

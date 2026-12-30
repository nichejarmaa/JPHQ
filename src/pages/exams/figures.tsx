// Our own drawings for the exam sections, made from numbers so that every scale shows exactly the
// value the question asks for. Lines use the text colour, so they work in both themes.
import type { ReactNode } from "react";
import type { Figure, ToolName } from "../../../shared/exams/types.ts";
import { cx } from "../../components/ui.tsx";

export const INK = "currentColor", FILL = "var(--color-line)", SOFT = "var(--color-paper)", ACCENT = "var(--color-accent)", BLUE = "var(--color-reading)";
const FONT = { fontFamily: "var(--font-sans)", fill: INK } as const;

export function Svg({ w, h, label, children, className, minWidth, max = w }: { w: number; h: number; label: string; children: ReactNode; className?: string; minWidth?: number; max?: number }) {
  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className={cx("block w-full h-auto text-ink mx-auto", className)} style={{ maxWidth: max, minWidth }}
      stroke={INK} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" fill="none">{children}</svg>
  );
}
export const T = ({ x, y, s = 13, a = "middle", children, bold, c = INK }: { x: number; y: number; s?: number; a?: "start" | "middle" | "end"; children: ReactNode; bold?: boolean; c?: string }) => (
  <text x={x} y={y} fontSize={s} textAnchor={a} fontWeight={bold ? 700 : 500} stroke="none" style={{ ...FONT, fill: c }}>{children}</text>
);
/** A letter with a line to what it names. */
const Mark = ({ x, y, to, children }: { x: number; y: number; to: [number, number]; children: string }) => (
  <g>
    <line x1={x} y1={y} x2={to[0]} y2={to[1]} stroke={ACCENT} />
    <circle cx={to[0]} cy={to[1]} r={2.5} fill={ACCENT} stroke="none" />
    <circle cx={x} cy={y} r={12} fill={SOFT} stroke={ACCENT} />
    <T x={x} y={y + 5} s={15} bold>{children}</T>
  </g>
);

// ---------- Scales ----------

// The vernier has 20 divisions over 39 mm, so each is 0.05 mm short of 2 mm: only one lines up.
function Caliper({ value }: { value: number }) {
  const mm = 15, first = Math.floor(value) - 3, x = (v: number) => 14 + (v - first) * mm, W = 14 * 2 + 47 * mm;
  return (
    <Svg w={W} h={128} minWidth={620} label="Main scale and vernier scale of a caliper">
      <rect x={1} y={8} width={W - 2} height={56} fill={SOFT} />
      <path d={`M${x(value) - 12} 64H${x(value + 39) + 12}V118H${x(value) - 12}Z`} fill={FILL} fillOpacity={0.45} />
      <g strokeWidth={1.1} strokeLinecap="butt">
        {Array.from({ length: 48 }, (_, i) => first + i).filter((m) => m >= 0).map((m) => (
          <g key={m}>
            <line x1={x(m)} x2={x(m)} y1={64} y2={m % 10 === 0 ? 34 : m % 5 === 0 ? 42 : 48} />
            {m % 10 === 0 && <T x={x(m)} y={28} s={16} bold>{m / 10}</T>}
          </g>
        ))}
        {Array.from({ length: 21 }, (_, i) => (
          <g key={i} stroke={BLUE}>
            <line x1={x(value + i * 1.95)} x2={x(value + i * 1.95)} y1={64} y2={i % 2 === 0 ? 86 : 78} />
            {i % 2 === 0 && <T x={x(value + i * 1.95)} y={102} s={14} c={BLUE}>{i / 2}</T>}
          </g>
        ))}
      </g>
    </Svg>
  );
}

function Micrometer({ value }: { value: number }) {
  const mm = 13, x = (v: number) => 34 + v * mm, edge = x(value), mid = 90, div = 11, now = Math.round((value % 0.5) * 100);
  const last = Math.floor(value * 2 + 1e-6);
  return (
    <Svg w={470} h={180} minWidth={330} label="Sleeve and thimble scale of a micrometer">
      <rect x={6} y={56} width={edge - 2} height={68} fill={SOFT} />
      <line x1={14} x2={edge} y1={mid} y2={mid} />
      <g strokeWidth={1.3} strokeLinecap="butt">
        {Array.from({ length: last + 1 }, (_, i) => i / 2).map((v) => Number.isInteger(v) ? (
          <g key={v}>
            <line x1={x(v)} x2={x(v)} y1={mid} y2={v % 5 === 0 ? mid - 18 : mid - 11} />
            {v % 5 === 0 && <T x={x(v)} y={mid - 22} s={13} bold>{v}</T>}
          </g>
        ) : <line key={v} x1={x(v)} x2={x(v)} y1={mid} y2={mid + 11} />)}
      </g>
      <path d={`M${edge} 34V146L${edge + 26} 166H${edge + 110}V14H${edge + 26}Z`} fill={FILL} fillOpacity={0.55} />
      <g strokeWidth={1.2}>
        {Array.from({ length: 11 }, (_, i) => now - 5 + i).map((n) => {
          const y = mid - (n - now) * div, v = ((n % 50) + 50) % 50;
          return (
            <g key={n}>
              <line x1={edge} x2={edge + (v % 5 === 0 ? 24 : 14)} y1={y} y2={y} />
              {v % 5 === 0 && <T x={edge + 42} y={y + 5} s={15} bold>{v}</T>}
            </g>
          );
        })}
      </g>
    </Svg>
  );
}

const polar = (cx0: number, cy: number, r: number, deg: number): [number, number] => [cx0 + r * Math.sin((deg * Math.PI) / 180), cy - r * Math.cos((deg * Math.PI) / 180)];

function Dial({ value }: { value: number }) {
  const c = 110, needle = polar(c, c, 82, value * 360), tail = polar(c, c, 22, value * 360 + 180);
  return (
    <Svg w={220} h={220} label="Dial gauge face">
      <circle cx={c} cy={c} r={106} fill={FILL} fillOpacity={0.5} /><circle cx={c} cy={c} r={98} fill={SOFT} />
      <g strokeWidth={1.1} strokeLinecap="butt">
        {Array.from({ length: 100 }, (_, i) => {
          const a = polar(c, c, 96, i * 3.6), b = polar(c, c, i % 10 === 0 ? 80 : i % 5 === 0 ? 85 : 89, i * 3.6);
          return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />;
        })}
      </g>
      {Array.from({ length: 10 }, (_, i) => { const p = polar(c, c, 69, i * 36); return <T key={i} x={p[0]} y={p[1] + 5} s={14} bold>{i * 10}</T>; })}
      <T x={c} y={c + 40} s={11}>0.01 mm</T>
      <line x1={tail[0]} y1={tail[1]} x2={needle[0]} y2={needle[1]} stroke={ACCENT} strokeWidth={2.4} /><circle cx={c} cy={c} r={5} fill={INK} />
    </Svg>
  );
}

function Tester({ value }: { value: number }) {
  const ang = (v: number) => -52 + (v / 15) * 104, cx0 = 160, cy = 178, n = polar(cx0, cy, 134, ang(value));
  return (
    <Svg w={320} h={216} label="Circuit tester scale, 0 to 15 volts">
      <rect x={4} y={4} width={312} height={176} rx={12} fill={SOFT} /><rect x={4} y={180} width={312} height={32} rx={8} fill={FILL} />
      <g strokeWidth={1.3} strokeLinecap="butt">
        {Array.from({ length: 31 }, (_, i) => i / 2).map((v) => {
          const a = polar(cx0, cy, 138, ang(v)), b = polar(cx0, cy, v % 5 === 0 ? 120 : Number.isInteger(v) ? 125 : 130, ang(v)), t = polar(cx0, cy, 106, ang(v));
          return <g key={v}><line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />{v % 5 === 0 && <T x={t[0]} y={t[1] + 5} s={16} bold>{v}</T>}</g>;
        })}
        <path d={`M${polar(cx0, cy, 138, -52).join(" ")}A138 138 0 0 1 ${polar(cx0, cy, 138, 52).join(" ")}`} />
      </g>
      <T x={cx0} y={122} s={14}>DC V</T>
      <line x1={cx0} y1={cy} x2={n[0]} y2={n[1]} stroke={ACCENT} strokeWidth={2} /><circle cx={cx0} cy={cy} r={8} fill={INK} />
      <T x={cx0} y={201} s={13}>DCV 15</T>
    </Svg>
  );
}

function Dipstick({ level }: { level: number }) {
  const y = (l: number) => 176 - l * 150;
  return (
    <Svg w={110} h={190} label="Oil dipstick with L and F marks">
      <rect x={42} y={6} width={18} height={176} rx={6} fill={SOFT} /><rect x={43} y={y(level)} width={16} height={181 - y(level)} rx={5} fill="#b7791f" stroke="none" />
      {([["F", 0.8], ["L", 0.3]] as const).map(([t, l]) => <g key={t}><line x1={36} x2={68} y1={y(l)} y2={y(l)} strokeWidth={2.4} /><T x={82} y={y(l) + 6} s={18} bold>{t}</T></g>)}
    </Svg>
  );
}

// ---------- Orders ----------

function Nuts({ order }: { order: number[] }) {
  const n = order.length, at = (i: number, r = 44) => polar(90, 90, r, (i * 360) / n), seq = order.map((_, k) => order.indexOf(k + 1));
  return (
    <Svg w={180} h={180} label={`Wheel with ${n} nuts numbered in order`}>
      <circle cx={90} cy={90} r={86} fill={FILL} fillOpacity={0.45} /><circle cx={90} cy={90} r={68} fill={SOFT} /><circle cx={90} cy={90} r={13} />
      {seq.slice(1).map((to, k) => {
        const a = at(seq[k]), b = at(to), d = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / d, (b[1] - a[1]) / d], e = [b[0] - u[0] * 14, b[1] - u[1] * 14];
        return (
          <g key={k} stroke={ACCENT} strokeWidth={1.4}>
            <line x1={a[0] + u[0] * 13} y1={a[1] + u[1] * 13} x2={e[0]} y2={e[1]} />
            <path d={`M${e[0]} ${e[1]}L${e[0] - u[0] * 7 - u[1] * 4} ${e[1] - u[1] * 7 + u[0] * 4}L${e[0] - u[0] * 7 + u[1] * 4} ${e[1] - u[1] * 7 - u[0] * 4}Z`} fill={ACCENT} />
          </g>
        );
      })}
      {order.map((num, i) => { const p = at(i); return <g key={i}><circle cx={p[0]} cy={p[1]} r={11.5} fill={SOFT} /><T x={p[0]} y={p[1] + 5} s={15} bold>{num}</T></g>; })}
    </Svg>
  );
}

function Head({ order }: { order: number[] }) {
  return (
    <Svg w={300} h={120} label="Cylinder head with ten numbered bolts">
      <rect x={4} y={6} width={292} height={108} rx={12} fill={FILL} fillOpacity={0.45} />
      {[0, 1, 2, 3].map((i) => <circle key={i} cx={63 + i * 58} cy={60} r={20} fill={SOFT} />)}
      {order.map((n, i) => { const x = 34 + (i % 5) * 58, y = i < 5 ? 26 : 94; return <g key={i}><circle cx={x} cy={y} r={13} fill={SOFT} /><T x={x} y={y + 5} s={15} bold>{n}</T></g>; })}
    </Svg>
  );
}

// ---------- Tools ----------

export const TOOLS: Record<ToolName, ReactNode> = {
  spanner: <><path d="M62 66L142 66L142 84L62 84" fill={FILL} /><path d="M64 60A24 24 0 1 0 64 90L48 84L34 84L30 75L34 66L48 66Z" fill={FILL} /><path d="M140 62A18 18 0 1 1 140 88L152 82L164 82L166 75L164 68L152 68Z" fill={FILL} /></>,
  ring: <><path d="M54 68H146V82H54Z" fill={FILL} /><circle cx={40} cy={75} r={24} fill={FILL} /><path d="M40 61L52 68V82L40 89L28 82V68Z" fill={SOFT} /><circle cx={162} cy={75} r={19} fill={FILL} /><path d="M162 64L171.500 69.500V80.500L162 86L152.500 80.500V69.500Z" fill={SOFT} /></>,
  torque: <><circle cx={28} cy={75} r={18} fill={FILL} /><rect x={20} y={48} width={16} height={12} fill={SOFT} /><rect x={44} y={69} width={76} height={12} fill={SOFT} /><rect x={104} y={64} width={40} height={22} fill={FILL} />{[110, 117, 124, 131, 138].map((x, i) => <line key={x} x1={x} x2={x} y1={64} y2={i % 2 ? 71 : 75} strokeWidth={1.2} />)}<rect x={144} y={62} width={50} height={26} rx={7} fill={FILL} />{[156, 166, 176].map((x) => <line key={x} x1={x} x2={x - 6} y1={64} y2={86} />)}<T x={124} y={104} s={11}>N·m</T></>,
  caliper: <><rect x={14} y={52} width={176} height={18} fill={FILL} />{Array.from({ length: 13 }, (_, i) => <line key={i} x1={84 + i * 8} x2={84 + i * 8} y1={52} y2={i % 5 ? 57 : 61} strokeWidth={1.1} />)}<path d="M14 52L22 28L27 52M14 70V128L34 104V70Z" fill={FILL} /><path d="M66 52L58 28L53 52M50 70V104L64 128V76H108V48H56V70Z" fill={SOFT} />{Array.from({ length: 6 }, (_, i) => <line key={i} x1={68 + i * 7} x2={68 + i * 7} y1={70} y2={64} strokeWidth={1.1} />)}</>,
  micrometer: <><path d="M44 56V70H34V58A46 46 0 0 1 34 58C34 116 104 116 104 66H94C94 100 50 100 50 56Z" fill={FILL} /><rect x={44} y={56} width={10} height={14} fill={SOFT} /><rect x={72} y={59} width={34} height={8} fill={SOFT} /><rect x={104} y={54} width={32} height={18} fill={SOFT} />{[110, 116, 122, 128].map((x) => <line key={x} x1={x} x2={x} y1={63} y2={57} strokeWidth={1.1} />)}<path d="M134 52L142 47H170V79H142L134 74Z" fill={FILL} />{[52, 58, 63, 68, 74].map((y) => <line key={y} x1={141} x2={148} y1={y} y2={y} strokeWidth={1.1} />)}<rect x={170} y={55} width={18} height={16} rx={3} fill={FILL} /></>,
  dial: <><rect x={94} y={104} width={12} height={22} fill={FILL} /><path d="M97 126H103V140L100 146L97 140Z" fill={FILL} /><circle cx={100} cy={62} r={46} fill={FILL} /><circle cx={100} cy={62} r={38} fill={SOFT} />{Array.from({ length: 20 }, (_, i) => { const a = polar(100, 62, 36, i * 18), b = polar(100, 62, i % 2 ? 32 : 28, i * 18); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1.2} />; })}<line x1={100} y1={62} x2={118} y2={40} stroke={ACCENT} strokeWidth={2.2} /><circle cx={100} cy={62} r={3.5} fill={INK} /><rect x={95} y={6} width={10} height={11} fill={FILL} /></>,
  feeler: <>{[-42, -29, -16, -3, 10].map((a) => <g key={a} transform={`rotate(${a} 52 104)`}><rect x={52} y={97} width={134} height={14} rx={6} fill={SOFT} /></g>)}<rect x={20} y={88} width={66} height={32} rx={14} fill={FILL} /><circle cx={52} cy={104} r={5} fill={SOFT} /><T x={60} y={40} s={11}>0.05 mm</T></>,
  tyreGauge: <><circle cx={64} cy={52} r={36} fill={FILL} /><circle cx={64} cy={52} r={29} fill={SOFT} />{Array.from({ length: 9 }, (_, i) => { const a = polar(64, 52, 27, -120 + i * 30), b = polar(64, 52, 21, -120 + i * 30); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1.2} />; })}<line x1={64} y1={52} x2={74} y2={34} stroke={ACCENT} strokeWidth={2.2} /><path d="M52 87H76V136H52Z" fill={FILL} /><path d="M76 118C112 118 104 62 140 62H156" strokeWidth={5} /><rect x={154} y={50} width={14} height={24} rx={3} fill={FILL} /><T x={64} y={71} s={9}>kPa</T><circle cx={180} cy={62} r={8} fill={SOFT} /></>,
  compression: <><circle cx={62} cy={48} r={36} fill={FILL} /><circle cx={62} cy={48} r={29} fill={SOFT} />{Array.from({ length: 9 }, (_, i) => { const a = polar(62, 48, 27, -120 + i * 30), b = polar(62, 48, 21, -120 + i * 30); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1.2} />; })}<line x1={62} y1={48} x2={50} y2={32} stroke={ACCENT} strokeWidth={2.2} /><path d="M62 84V112C62 142 120 140 132 104" strokeWidth={5} /><rect x={120} y={62} width={24} height={42} fill={FILL} /><path d="M124 62V34H140V62" fill={SOFT} />{[38, 44, 50, 56].map((y) => <line key={y} x1={122} x2={142} y1={y} y2={y - 4} />)}<T x={62} y={67} s={9}>kPa</T><T x={176} y={50} s={10}>plug</T><T x={176} y={62} s={10}>thread</T></>,
  hydrometer: <><path d="M84 8H116L112 36H88Z" fill={FILL} /><rect x={86} y={36} width={28} height={76} rx={6} fill={SOFT} /><path d="M97 112H103V142H97Z" fill={FILL} /><path d="M87 78H113V106A5 5 0 0 1 108 111H92A5 5 0 0 1 87 106Z" fill={BLUE} fillOpacity={0.35} stroke="none" /><path d="M97 50H103V82L108 90V102H92V90L97 82Z" fill={FILL} />{[56, 62, 68, 74].map((y) => <line key={y} x1={97} x2={103} y1={y} y2={y} strokeWidth={1.1} />)}</>,
  stand: <><path d="M88 60H112L140 138H60Z" fill={FILL} /><path d="M92 84H108L118 122H82Z" fill={SOFT} /><rect x={92} y={24} width={16} height={40} fill={SOFT} />{[32, 40, 48, 56].map((y) => <line key={y} x1={92} x2={98} y1={y} y2={y + 3} />)}<path d="M76 10V24H124V10L112 16H88Z" fill={FILL} /><path d="M112 54L140 44" strokeWidth={4} /></>,
};
const Tool = ({ name }: { name: ToolName }) => <Svg w={200} h={150} label="Tool">{TOOLS[name]}</Svg>;

// ---------- Car parts ----------

const Tyre = ({ x, y, w, h, a = 0 }: { x: number; y: number; w: number; h: number; a?: number }) => <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={w / 3} fill={FILL} transform={`rotate(${a} ${x} ${y})`} />;

function Align({ kind }: { kind: "camber" | "toe" | "toeout" }) {
  if (kind === "camber") return (
    <Svg w={220} h={150} label="Wheel seen from the front">
      <line x1={10} x2={210} y1={136} y2={136} strokeWidth={2.4} />
      <Tyre x={62} y={78} w={32} h={114} a={-9} /><Tyre x={158} y={78} w={32} h={114} a={9} /><path d="M80 78H140" strokeWidth={4} />
      <line x1={70} x2={70} y1={136} y2={10} stroke={ACCENT} strokeDasharray="5 4" /><line x1={71} y1={134} x2={52} y2={12} stroke={ACCENT} />
      <line x1={150} x2={150} y1={136} y2={10} stroke={ACCENT} strokeDasharray="5 4" /><line x1={149} y1={134} x2={168} y2={12} stroke={ACCENT} />
    </Svg>
  );
  const a = kind === "toe" ? 9 : -9;
  return (
    <Svg w={220} h={150} label="Front wheels seen from above, front of the car at the top">
      <path d="M110 40V14M102 22L110 12L118 22" stroke={ACCENT} strokeWidth={2.4} />
      <path d="M58 76H162" strokeWidth={4} /><rect x={88} y={56} width={44} height={86} rx={8} fill={SOFT} />
      <Tyre x={44} y={76} w={30} h={86} a={a} /><Tyre x={176} y={76} w={30} h={86} a={-a} />
      <line x1={44 - (a / 9) * -12} y1={8} x2={44 - (a / 9) * 12} y2={144} stroke={ACCENT} strokeDasharray="5 4" /><line x1={176 - (a / 9) * 12} y1={8} x2={176 + (a / 9) * 12} y2={144} stroke={ACCENT} strokeDasharray="5 4" />
    </Svg>
  );
}

function Wear({ at }: { at: "center" | "edges" }) {
  const worn = (x: number) => (at === "center" ? x > 62 && x < 138 : x < 62 || x > 138);
  return (
    <Svg w={200} h={170} label="Tyre tread; the smooth part without grooves is worn">
      <rect x={20} y={6} width={160} height={158} rx={26} fill={INK} fillOpacity={0.75} />
      {[34, 58, 82, 106, 130, 154].map((x) => (
        <g key={x}>{worn(x + 6)
          ? <rect x={x - 5} y={8} width={23} height={154} fill={SOFT} fillOpacity={0.75} stroke="none" />
          : Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${x - 2} ${20 + i * 16}l14 7`} stroke={SOFT} strokeWidth={4} />)}</g>
      ))}
    </Svg>
  );
}

function DiscBrake() {
  return (
    <Svg w={300} h={190} label="Disc brake with two parts marked A and B">
      <circle cx={130} cy={98} r={80} fill={FILL} fillOpacity={0.6} /><circle cx={130} cy={98} r={36} fill={SOFT} />
      {[0, 72, 144, 216, 288].map((d) => { const p = polar(130, 98, 23, d); return <circle key={d} cx={p[0]} cy={p[1]} r={4} />; })}
      <path d="M176 24C218 44 230 74 226 112L196 112C200 84 190 62 160 48Z" fill={SOFT} />
      <path d="M170 42C198 56 208 78 206 106L190 106C192 86 184 68 162 56Z" fill={BLUE} fillOpacity={0.55} />
      <Mark x={24} y={24} to={[80, 66]}>A</Mark><Mark x={268} y={56} to={[196, 82]}>B</Mark>
    </Svg>
  );
}

function Battery() {
  return (
    <Svg w={280} h={170} label="Battery with two terminals marked A and B">
      <rect x={40} y={66} width={170} height={96} rx={8} fill={FILL} fillOpacity={0.6} /><rect x={62} y={46} width={26} height={20} rx={4} fill={SOFT} /><rect x={164} y={48} width={20} height={18} rx={4} fill={SOFT} />
      <T x={75} y={92} s={26} bold c={ACCENT}>＋</T><T x={174} y={92} s={26} bold>−</T><T x={125} y={130} s={16}>12 V</T>
      <path d="M174 48C178 22 236 30 246 78V120" strokeWidth={4} /><path d="M228 122H264M234 130H258M240 138H252" strokeWidth={2.4} />
      <Mark x={30} y={26} to={[72, 52]}>A</Mark><Mark x={134} y={22} to={[168, 54]}>B</Mark>
    </Svg>
  );
}

function CaliperJaws() {
  return (
    <Svg w={300} h={190} label="Vernier caliper with its two pairs of jaws marked A and B">
      <rect x={60} y={64} width={232} height={24} fill={FILL} />{Array.from({ length: 20 }, (_, i) => <line key={i} x1={176 + i * 6} x2={176 + i * 6} y1={64} y2={i % 5 ? 70 : 76} strokeWidth={1.1} />)}
      <path d="M60 64L72 26L80 64M60 88V176L90 140V88Z" fill={FILL} /><path d="M126 64L114 26L106 64M116 88V140L134 176V98H200V56H122V88Z" fill={SOFT} />
      <Mark x={24} y={150} to={[80, 142]}>A</Mark><Mark x={36} y={30} to={[78, 46]}>B</Mark>
    </Svg>
  );
}

function Belt() {
  return (
    <Svg w={300} h={170} label="Belt round two pulleys with two places marked A and B">
      <path d="M78 34H222M78 146L222 130" strokeWidth={7} stroke={INK} /><path d="M78 34A56 56 0 0 0 78 146M222 34A48 48 0 0 1 222 130" strokeWidth={7} />
      <circle cx={78} cy={90} r={50} fill={FILL} /><circle cx={78} cy={90} r={8} fill={SOFT} /><circle cx={222} cy={82} r={42} fill={FILL} /><circle cx={222} cy={82} r={8} fill={SOFT} />
      <Mark x={150} y={78} to={[150, 38]}>A</Mark><Mark x={272} y={18} to={[258, 52]}>B</Mark>
    </Svg>
  );
}

function Lift({ on }: { on: "stands" | "jack" }) {
  const stand = (x: number) => <path key={x} d={`M${x - 5} 92H${x + 5}L${x + 15} 138H${x - 15}Z`} fill={ACCENT} fillOpacity={0.35} stroke={ACCENT} />;
  return (
    <Svg w={260} h={150} label={on === "stands" ? "Car resting on stands" : "Car resting on one jack"}>
      <line x1={6} x2={254} y1={139} y2={139} strokeWidth={2.4} />
      <path d="M22 92V66L62 60L92 32H168L196 60L238 66V92Z" fill={FILL} fillOpacity={0.6} /><path d="M100 40H128V60H82ZM136 40H162L180 60H136Z" fill={SOFT} />
      <circle cx={66} cy={94} r={18} fill={FILL} /><circle cx={194} cy={94} r={18} fill={FILL} />
      {on === "stands" ? [104, 156].map(stand) : <><path d="M96 136H164V126H96Z" fill={ACCENT} fillOpacity={0.35} stroke={ACCENT} /><path d="M126 126V94H134V126" stroke={ACCENT} fill={SOFT} /><path d="M164 131L204 120" stroke={ACCENT} strokeWidth={3} /></>}
    </Svg>
  );
}

export function FigureView({ fig }: { fig: Figure }) {
  switch (fig.f) {
    case "caliper": return <div className="overflow-x-auto"><Caliper value={fig.value} /></div>;
    case "micrometer": return <Micrometer value={fig.value} />;
    case "dial": return <Dial value={fig.value} />;
    case "tester": return <Tester value={fig.value} />;
    case "nuts": return <Nuts order={fig.order} />;
    case "head": return <Head order={fig.order} />;
    case "tool": return <Tool name={fig.name} />;
    case "align": return <Align kind={fig.kind} />;
    case "dipstick": return <Dipstick level={fig.level} />;
    case "lift": return <Lift on={fig.on} />;
    case "wear": return <Wear at={fig.at} />;
    case "caliperJaws": return <CaliperJaws />;
    case "battery": return <Battery />;
    case "discBrake": return <DiscBrake />;
    case "belt": return <Belt />;
  }
}

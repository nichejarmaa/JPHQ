// The drawings of the beginner lessons. Every numbered label carries the part's English name, in the order
// of that lesson's parts list (content/exams/auto-lessons.json). They are simplified on purpose: they show
// what is joined to what and which way things move, not what a real part looks like.
// Colours mean the same everywhere: blue is cold or fresh air, red is hot, burnt or live, amber is oil or fluid.
import type { ReactNode } from "react";
import { ACCENT as HOT, BLUE as COLD, FILL, INK, SOFT, Svg, T, TOOLS } from "./figures.tsx";

const OIL = "#b7791f", GREEN = "#4f9a7d", PANEL = "var(--color-panel)";

/** A label: its number and name in a pill, with a line to the part. */
const L = ({ n, t, x, y, to }: { n?: number; t: string; x: number; y: number; to?: [number, number] }) => {
  const text = n === undefined ? t : `${n} ${t}`, w = 14 + text.length * 6.9;
  return (
    <g>
      {to && <><line x1={x} y1={y} x2={to[0]} y2={to[1]} strokeWidth={1.3} /><circle cx={to[0]} cy={to[1]} r={2.8} fill={INK} stroke={PANEL} strokeWidth={1} /></>}
      <rect x={x - w / 2} y={y - 11} width={w} height={22} rx={11} fill={PANEL} strokeWidth={1.3} /><T x={x} y={y + 4.5} s={13}>{text}</T>
    </g>
  );
};
/** A path that ends in an arrow head; `a` is the direction of the head in degrees. */
const Go = ({ d, end, a, c = INK, w = 2.6 }: { d: string; end: [number, number]; a: number; c?: string; w?: number }) => (
  <g stroke={c} strokeWidth={w}><path d={d} /><path d="M-9 -5.500L0 0L-9 5.5" transform={`translate(${end[0]} ${end[1]}) rotate(${a})`} /></g>
);
const Wheel = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx={7} fill={INK} fillOpacity={0.5} />;
const Cog = ({ x, y, r }: { x: number; y: number; r: number }) => <g><circle cx={x} cy={y} r={r + 2.5} strokeDasharray="3.2 3.2" strokeWidth={4} /><circle cx={x} cy={y} r={r} fill={FILL} /></g>;

// ---------- 1 Engine ----------

const Engine = () => (
  <Svg w={340} h={330} max={460} label="One cylinder of an engine, cut open. The burning gas is above the piston; the crankshaft is at the bottom.">
    <path d="M112 212C92 232 92 298 126 314H214C248 298 248 232 228 212" strokeOpacity={0.5} />
    <rect x={112} y={98} width={22} height={116} fill={FILL} /><rect x={206} y={98} width={22} height={116} fill={FILL} />
    <path d="M112 52H228V98H112Z" fill={FILL} />
    <path d="M112 58H130C150 58 163 74 163 98H139C139 86 136 78 126 78H112Z" fill={COLD} fillOpacity={0.45} /><path d="M228 58H210C190 58 177 74 177 98H201C201 86 204 78 214 78H228Z" fill={HOT} fillOpacity={0.45} />
    <Go d="M84 68H106" end={[108, 68]} a={0} c={COLD} w={3} /><Go d="M232 68H256" end={[258, 68]} a={0} c={HOT} w={3} />
    <rect x={135} y={99} width={70} height={20} fill={HOT} fillOpacity={0.4} stroke="none" />
    <path d="M151 38V92M189 38V92" strokeWidth={4} /><path d="M138 99H164L155 91H147ZM176 99H202L193 91H185Z" fill={SOFT} />
    <path d="M165 36H175V76H165ZM167 76H173V98H167Z" fill={SOFT} /><path d="M170 98V104M166 109H174V98" strokeWidth={2} /><path d="M158 106L163 109M182 106L177 109M160 114L164 111M180 114L176 111" stroke={HOT} strokeWidth={2} />
    <path d="M151 4C162 4 163 20 160 28C157 37 145 37 142 28C139 20 140 4 151 4Z" fill={FILL} /><circle cx={151} cy={26} r={3} fill={INK} /><path d="M213 20C213 30 200 33 191 34C182 35 178 28 180 22C182 14 213 10 213 20Z" fill={FILL} /><circle cx={189} cy={25} r={3} fill={INK} />
    <path d="M136 120H204V160C204 164 200 166 196 166H190V152H150V166H144C140 166 136 164 136 160Z" fill={SOFT} /><path d="M136 126H204M136 132H204M136 139H204" strokeWidth={2.4} />
    <path d="M170 262L166 250L184 240A11 11 0 0 1 203 250L190 272Z" fill={FILL} /><path d="M170 262L150 246A34 34 0 0 0 168 296A34 34 0 0 0 186 290Z" fill={FILL} />
    <path d="M163.5 151L182 250.500L202 246L176.5 148.500Z" fill={SOFT} /><circle cx={170} cy={150} r={6.5} fill={SOFT} /><circle cx={192} cy={248} r={10} fill={SOFT} /><circle cx={192} cy={248} r={4} fill={INK} />
    <circle cx={170} cy={264} r={10} fill={SOFT} /><circle cx={170} cy={264} r={3} fill={INK} />
    <Go d="M214 246A46 46 0 0 1 206 292" end={[204, 294]} a={128} />
    <L n={6} t="camshaft" x={52} y={18} to={[143, 20]} /><L n={5} t="valve" x={38} y={106} to={[143, 95]} /><L n={2} t="piston" x={44} y={152} to={[142, 150]} /><L n={4} t="crankshaft" x={54} y={274} to={[160, 266]} />
    <L n={7} t="spark plug" x={284} y={18} to={[173, 44]} /><L n={8} t="cylinder head" x={276} y={112} to={[222, 90]} /><L n={1} t="cylinder" x={292} y={160} to={[216, 160]} /><L n={3} t="connecting rod" x={276} y={206} to={[182, 200]} />
    <T x={46} y={72} s={12} c={COLD}>mixture in</T><T x={298} y={72} s={12} c={HOT}>burnt gas</T>
  </Svg>
);

const STEP: { jp: string; en: string; top: number; down: boolean; in?: boolean; out?: boolean; spark?: boolean }[] = [
  { jp: "吸入", en: "in", top: 92, down: true, in: true }, { jp: "圧縮", en: "squeeze", top: 62, down: false }, { jp: "燃焼", en: "burn", top: 70, down: true, spark: true }, { jp: "排気", en: "out", top: 76, down: false, out: true },
];
const Strokes = () => (
  <Svg w={340} h={206} max={510} label="The four steps: mixture in with the piston going down, squeeze with the piston going up, burn with the piston pushed down, burnt gas out with the piston going up">
    {STEP.map((s, i) => {
      const x = 4 + i * 85, gas = s.spark ? HOT : s.out ? INK : COLD, valve = (at: number, open?: boolean) => <path d={`M${at} ${open ? 22 : 12}V${open ? 48 : 38}M${at - 8} ${open ? 50 : 40}H${at + 8}`} strokeWidth={3} />;
      return (
        <g key={s.jp}>
          <rect x={x + 9} y={42} width={46} height={s.top - 42} fill={gas} fillOpacity={s.spark ? 0.6 : s.out ? 0.25 : i === 1 ? 0.55 : 0.25} stroke="none" />
          <path d={`M${x + 8} 40V146M${x + 56} 40V146M${x + 8} 40H${x + 11}M${x + 30} 40H${x + 34}M${x + 53} 40H${x + 56}`} strokeWidth={2.6} />
          {valve(x + 22, s.in)}{valve(x + 42, s.out)}
          {s.in && <Go d={`M${x + 8} 6C${x + 8} 18 ${x + 10} 26 ${x + 13} 40`} end={[x + 14, 44]} a={74} c={COLD} w={3} />}
          {s.out && <Go d={`M${x + 50} 46C${x + 53} 32 ${x + 56} 22 ${x + 57} 10`} end={[x + 57, 6]} a={-86} c={HOT} w={3} />}
          {s.spark && <path d={`M${x + 34} 44L${x + 28} 55H${x + 36}L${x + 30} 67`} stroke={HOT} strokeWidth={3} />}
          <rect x={x + 9.5} y={s.top} width={45} height={24} rx={2} fill={SOFT} /><path d={`M${x + 10} ${s.top + 6}H${x + 54}M${x + 10} ${s.top + 11}H${x + 54}`} strokeWidth={1.4} /><path d={`M${x + 32} ${s.top + 24}V150`} strokeWidth={4} />
          <Go d={s.down ? `M${x + 69} 74V114` : `M${x + 69} 118V78`} end={[x + 69, s.down ? 117 : 75]} a={s.down ? 90 : -90} w={3} />
          <T x={x + 34} y={174} s={17} bold>{`${i + 1} ${s.jp}`}</T><T x={x + 34} y={194} s={13}>{s.en}</T>
        </g>
      );
    })}
  </Svg>
);

// ---------- 2 Lubrication, 3 cooling, 4 fuel ----------

const Lubrication = () => (
  <Svg w={340} h={306} max={460} label="The oil's way: from the pan through pump and filter up to the crankshaft and camshaft, then dripping back">
    <path d="M96 24H248V206H96Z" fill={FILL} fillOpacity={0.3} /><path d="M96 206H248L232 276H114Z" fill={SOFT} /><path d="M102 230H242L232 276H114Z" fill={OIL} fillOpacity={0.55} stroke="none" />
    <circle cx={186} cy={168} r={24} fill={SOFT} /><T x={186} y={164} s={11}>crank-</T><T x={186} y={177} s={11}>shaft</T><rect x={134} y={40} width={104} height={24} rx={12} fill={SOFT} /><T x={186} y={56} s={11}>camshaft</T>
    <path d="M150 256V262H138" stroke={OIL} strokeWidth={4} /><circle cx={150} cy={244} r={14} fill={SOFT} /><path d="M150 234V254M140 244H160M143 237L157 251M157 237L143 251" strokeWidth={1.3} />
    <Go d="M136 244H124V190H84" end={[82, 190]} a={180} c={OIL} w={4} />
    <rect x={38} y={160} width={42} height={58} rx={7} fill={SOFT} />{[47, 55, 63, 71].map((x) => <line key={x} x1={x} x2={x} y1={168} y2={210} strokeWidth={1.3} />)}
    <Go d="M59 160V130H112V168H156" end={[159, 168]} a={0} c={OIL} w={4} /><Go d="M112 130V52H128" end={[131, 52]} a={0} c={OIL} w={4} />
    {[[176, 72, 128], [206, 72, 128], [186, 198, 222], [226, 72, 222]].map(([x, a, b]) => <Go key={`${x}${a}`} d={`M${x} ${a}V${b}`} end={[x, b + 3]} a={90} c={OIL} w={2} />)}
    <path d="M286 86L228 258" strokeWidth={3} /><circle cx={289} cy={77} r={9} strokeWidth={3} /><path d="M236 224L243 226M231 240L238 242" strokeWidth={2.4} />
    <L n={1} t="oil pan" x={290} y={284} to={[232, 266]} /><L n={2} t="oil pump" x={106} y={294} to={[145, 252]} /><L n={3} t="oil filter" x={53} y={244} to={[57, 206]} /><L n={4} t="dipstick" x={292} y={42} to={[289, 70]} />
  </Svg>
);

const Cooling = () => (
  <Svg w={340} h={280} max={460} label="The coolant's way: hot from the engine through the thermostat to the radiator, and cool back through the pump">
    <rect x={186} y={64} width={142} height={150} rx={8} fill={FILL} fillOpacity={0.4} />{[214, 257, 300].map((x) => <g key={x}><circle cx={x} cy={140} r={19} stroke={HOT} strokeWidth={5} strokeOpacity={0.55} /><circle cx={x} cy={140} r={12} fill={SOFT} /></g>)}<T x={257} y={82} s={12}>engine</T>
    <Go d="M206 190H308V100H214" end={[211, 100]} a={180} c={HOT} w={2.4} />
    <rect x={40} y={66} width={46} height={150} rx={3} fill={SOFT} />{Array.from({ length: 11 }, (_, i) => <line key={i} x1={44} x2={82} y1={78 + i * 12.6} y2={78 + i * 12.6} strokeWidth={1.3} />)}<rect x={52} y={52} width={22} height={14} rx={3} fill={FILL} />
    <Go d="M186 100H92" end={[89, 100]} a={180} c={HOT} w={5} /><Go d="M86 190H166" end={[169, 190]} a={0} c={COLD} w={5} />
    <rect x={170} y={86} width={18} height={28} rx={3} fill={SOFT} /><path d="M179 90V110M173 100H185" strokeWidth={2.4} />
    <circle cx={188} cy={190} r={16} fill={SOFT} /><path d="M188 178C196 182 196 186 188 190C180 194 180 198 188 202M176 190C180 182 184 182 188 190C192 198 196 198 200 190" strokeWidth={1.6} />
    <path d="M122 145C113 128 115 116 122 112C129 116 131 128 122 145ZM122 145C131 162 129 174 122 178C115 174 113 162 122 145Z" fill={FILL} /><circle cx={122} cy={145} r={5} fill={INK} />
    {[120, 145, 170].map((y) => <Go key={y} d={`M6 ${y}H29`} end={[32, y]} a={0} c={COLD} w={2} />)}<T x={18} y={106} s={12} c={COLD}>air</T>
    <L n={4} t="cap" x={34} y={24} to={[60, 56]} /><L n={2} t="thermostat" x={160} y={36} to={[179, 90]} /><L n={3} t="radiator" x={50} y={250} to={[62, 206]} /><L n={5} t="fan" x={128} y={222} to={[124, 170]} /><L n={1} t="water pump" x={214} y={252} to={[190, 200]} />
  </Svg>
);

const Fan = ({ x, y }: { x: number; y: number }) => <g><circle cx={x} cy={y} r={17} fill={SOFT} />{[0, 60, 120].map((d) => <path key={d} d="M0 -13C5 -6 -5 6 0 13" transform={`translate(${x} ${y}) rotate(${d})`} strokeWidth={1.6} />)}</g>;
const Fuel = () => (
  <Svg w={340} h={330} max={460} label="Air comes in through the cleaner and the turbo, fuel through pump and injector; burnt gas leaves through turbo, catalyst and muffler">
    <rect x={12} y={44} width={56} height={50} rx={4} fill={SOFT} />{[22, 31, 40, 49, 58].map((x) => <line key={x} x1={x} x2={x} y1={51} y2={87} strokeWidth={1.4} />)}
    <Go d="M68 69H100" end={[103, 69]} a={0} c={COLD} w={5} /><path d="M122 86V110" strokeWidth={5} /><Fan x={122} y={69} /><Fan x={122} y={127} />
    <Go d="M139 69H184" end={[187, 69]} a={0} c={COLD} w={5} /><rect x={190} y={52} width={92} height={96} rx={6} fill={FILL} fillOpacity={0.5} /><T x={236} y={126} s={13}>engine</T>
    <path d="M230 30H244V52L237 62L230 52Z" fill={SOFT} /><path d="M237 64L226 84M237 64V88M237 64L248 84" stroke={OIL} strokeWidth={2} strokeDasharray="3 4" />
    <Go d="M190 127H142" end={[142, 127]} a={180} c={HOT} w={5} /><path d="M122 144V216H138" stroke={HOT} strokeWidth={5} />
    <rect x={138} y={198} width={54} height={36} rx={12} fill={SOFT} />{[148, 156, 164, 172, 180].map((x) => <line key={x} x1={x} x2={x} y1={203} y2={229} strokeWidth={1.3} />)}
    <path d="M192 216H214" stroke={HOT} strokeWidth={5} /><rect x={214} y={194} width={74} height={44} rx={18} fill={SOFT} /><path d="M238 196V224M264 236V208" strokeWidth={2} /><Go d="M288 216H306" end={[309, 216]} a={0} c={HOT} w={3} />
    <path d="M210 264H336V318H226C216 318 210 312 210 304Z" fill={SOFT} /><path d="M211 288H335V317H226C216 317 211 311 211 304Z" fill={OIL} fillOpacity={0.45} stroke="none" /><rect x={312} y={278} width={16} height={32} rx={3} fill={FILL} /><T x={258} y={281} s={12}>fuel tank</T>
    <path d="M320 278V18H237V30" stroke={OIL} strokeWidth={3} /><Go d="M320 120V100" end={[320, 98]} a={-90} c={OIL} w={3} />
    <L n={1} t="air cleaner" x={58} y={20} to={[42, 50]} /><L n={3} t="injector" x={160} y={22} to={[232, 40]} /><L n={4} t="turbo" x={48} y={128} to={[107, 122]} /><L n={5} t="catalyst" x={62} y={252} to={[144, 226]} /><L n={6} t="muffler" x={250} y={172} to={[250, 200]} /><L n={2} t="fuel pump" x={140} y={306} to={[314, 302]} />
  </Svg>
);

// ---------- 5 Electricity ----------

const Electric = () => (
  <Svg w={372} h={296} max={520} label="Current flows from the battery's plus side through starter, lamp or ignition coil and back through the car body to minus">
    <path d="M10 250H362" strokeWidth={7} strokeOpacity={0.45} /><T x={186} y={275} s={13}>the metal body: the way back to minus</T><path d="M44 104V46H350" stroke={HOT} strokeWidth={3.4} />
    <rect x={14} y={110} width={72} height={60} rx={5} fill={FILL} /><rect x={36} y={100} width={16} height={10} fill={SOFT} /><rect x={64} y={102} width={11} height={8} fill={SOFT} /><T x={44} y={132} s={20} bold c={HOT}>＋</T><T x={70} y={132} s={20} bold>−</T><T x={50} y={158} s={14}>12 V</T><path d="M70 102V90H100V250" strokeWidth={3} />
    <path d="M136 46V108" stroke={HOT} strokeWidth={3.4} /><circle cx={136} cy={136} r={28} fill={SOFT} /><path d="M126 145V127L136 139L146 127V145" strokeWidth={3} /><path d="M136 164V250" strokeWidth={3} />
    <path d="M212 46V108" stroke={HOT} strokeWidth={3.4} /><circle cx={212} cy={136} r={28} fill={SOFT} /><path d="M198 136C203 122 209 122 212 136C215 150 221 150 226 136" strokeWidth={2.6} /><path d="M212 164V250" strokeWidth={3} />
    <path d="M278 46V62" stroke={HOT} strokeWidth={3.4} /><rect x={267} y={62} width={22} height={34} rx={5} fill={SOFT} /><path d="M278 62V70C270 76 286 82 278 88V96" strokeWidth={1.8} /><path d="M278 96V114" stroke={HOT} strokeWidth={3.4} />
    <rect x={260} y={114} width={36} height={34} rx={4} fill={SOFT} /><path d="M278 114V123L289 136M278 148V139" strokeWidth={2.6} /><path d="M278 148V186" strokeWidth={3} /><circle cx={278} cy={202} r={16} fill={SOFT} /><path d="M267 191L289 213M289 191L267 213" /><path d="M278 218V250" strokeWidth={3} /><T x={314} y={214} s={12}>lamp</T>
    <path d="M350 46V84" stroke={HOT} strokeWidth={3.4} /><rect x={334} y={84} width={32} height={50} rx={5} fill={FILL} /><path d="M343 92C337 97 349 101 343 106C337 111 349 115 343 120M357 92C351 95 363 98 357 101C351 104 363 107 357 110C351 113 363 116 357 120" strokeWidth={1.5} />
    <path d="M350 134V150" stroke={HOT} strokeWidth={3.4} /><path d="M344 150H356V176H344ZM347 176H353V190H347Z" fill={SOFT} /><path d="M350 190V196M344 201H356M344 201V250" strokeWidth={2.4} /><path d="M358 196L364 193M358 204L365 206" stroke={HOT} strokeWidth={2} />
    <L n={1} t="battery" x={48} y={190} to={[28, 162]} /><L n={2} t="starter" x={136} y={208} to={[136, 158]} /><L n={3} t="alternator" x={212} y={78} to={[212, 114]} /><L n={4} t="fuse" x={222} y={20} to={[271, 74]} /><L n={5} t="relay" x={313} y={168} to={[291, 142]} /><L n={6} t="ignition coil" x={311} y={20} to={[350, 86]} />
  </Svg>
);

// ---------- 6 Drivetrain, 7 suspension, 8 brakes, 9 tyres ----------

const Drivetrain = () => (
  <Svg w={372} h={236} max={560} label="Rear-wheel drive seen from above: engine, clutch, gearbox, propeller shaft, differential and the two drive shafts">
    <rect x={10} y={36} width={350} height={156} rx={34} strokeOpacity={0.4} /><T x={22} y={118} s={11} a="start">front</T>
    <Wheel x={76} y={52} w={52} h={20} /><Wheel x={76} y={176} w={52} h={20} /><Wheel x={308} y={52} w={52} h={20} /><Wheel x={308} y={176} w={52} h={20} />
    <rect x={52} y={82} width={52} height={64} rx={5} fill={FILL} /><T x={78} y={118} s={12}>engine</T>
    <rect x={104} y={86} width={9} height={56} fill={INK} fillOpacity={0.45} /><rect x={115} y={90} width={7} height={48} fill={HOT} fillOpacity={0.7} /><rect x={124} y={86} width={8} height={56} fill={SOFT} />
    <path d="M134 92H176L188 102V126L176 136H134Z" fill={FILL} /><Cog x={151} y={114} r={10} /><Cog x={171} y={114} r={6} />
    <path d="M188 114H200" strokeWidth={6} /><rect x={208} y={107} width={66} height={14} fill={SOFT} />{[204, 278].map((x) => <path key={x} d={`M${x - 5} 107L${x + 5} 121M${x + 5} 107L${x - 5} 121`} strokeWidth={3} />)}<path d="M282 114H290" strokeWidth={6} />
    <path d="M308 62V96M308 132V166" strokeWidth={8} /><circle cx={308} cy={114} r={20} fill={FILL} /><Cog x={308} y={114} r={9} />
    <Go d="M212 138H264" end={[267, 138]} a={0} c={HOT} w={3} />
    <L n={1} t="clutch" x={96} y={16} to={[118, 94]} /><L n={2} t="gearbox" x={182} y={16} to={[158, 97]} /><L n={3} t="propeller shaft" x={186} y={218} to={[236, 118]} /><L n={4} t="differential" x={232} y={72} to={[295, 105]} /><L n={5} t="drive shaft" x={312} y={218} to={[308, 150]} />
  </Svg>
);

const zig = (x: number, y0: number, y1: number, n: number, w: number) => `M${x} ${y0}` + Array.from({ length: n * 2 }, (_, i) => `L${x + (i % 2 ? w : -w)} ${(y0 + ((i + 0.5) * (y1 - y0)) / (n * 2)).toFixed(1)}`).join("") + `L${x} ${y1}`;
const Suspension = () => (
  <Svg w={372} h={290} max={520} label="Front wheels, springs, shock absorbers and steering, seen from the front of the car">
    <path d="M70 48C70 40 78 38 88 38H284C294 38 302 40 302 48V56H70Z" fill={FILL} fillOpacity={0.6} /><T x={250} y={51} s={12}>car body</T>
    <Wheel x={36} y={168} w={38} h={116} /><Wheel x={336} y={168} w={38} h={116} /><path d="M4 228H368" strokeWidth={3} />
    {[98, 274].map((x, i) => { const s = i ? -1 : 1; return (
      <g key={x}><path d={`M${x - 42 * s} 168H${x}`} strokeWidth={6} /><path d={`M${x} 194L${x + 46 * s} 204`} strokeWidth={6} /><path d={`M${x} 56V120`} strokeWidth={4} /><rect x={x - 8} y={112} width={16} height={84} rx={4} fill={SOFT} /><path d={zig(x, 60, 136, 5, 22)} strokeWidth={4} stroke={COLD} /></g>); })}
    <rect x={142} y={196} width={88} height={14} rx={3} fill={FILL} /><path d="M94 208C118 236 136 238 160 238H212C236 238 254 236 278 208" stroke={HOT} strokeWidth={5} />
    <path d="M148 172L58 180M224 172L314 180" strokeWidth={4} /><rect x={144} y={162} width={84} height={20} rx={6} fill={FILL} />{Array.from({ length: 9 }, (_, i) => <line key={i} x1={153 + i * 8.2} x2={153 + i * 8.2} y1={165} y2={172} strokeWidth={1.5} />)}
    <circle cx={186} cy={158} r={8} fill={SOFT} /><path d="M186 150L198 118" strokeWidth={5} /><ellipse cx={202} cy={108} rx={30} ry={13} fill={SOFT} transform="rotate(18 202 108)" /><ellipse cx={202} cy={108} rx={7} ry={4} fill={FILL} transform="rotate(18 202 108)" /><Go d="M150 152H128" end={[125, 152]} a={180} w={2} /><Go d="M222 152H244" end={[247, 152]} a={0} w={2} />
    <L n={1} t="coil spring" x={62} y={16} to={[84, 84]} /><L n={2} t="shock absorber" x={68} y={264} to={[98, 178]} /><L n={3} t="stabilizer" x={186} y={264} to={[186, 239]} /><L n={4} t="steering" x={176} y={78} to={[196, 100]} /><L n={5} t="tie rod" x={294} y={264} to={[262, 176]} />
  </Svg>
);

const Brakes = () => (
  <Svg w={372} h={330} max={520} label="The push goes from the pedal through the master cylinder and pipes to a disc brake and a drum brake">
    <path d="M22 22L46 96" strokeWidth={6} /><rect x={32} y={92} width={34} height={13} rx={4} fill={FILL} transform="rotate(-16 49 98)" /><Go d="M88 128L64 112" end={[62, 111]} a={213} c={HOT} w={3} /><T x={84} y={146} s={12} c={HOT}>your foot</T><path d="M33 56H66" strokeWidth={4} />
    <path d="M66 28C92 28 96 42 96 57C96 72 92 86 66 86Z" fill={FILL} /><T x={80} y={18} s={12}>booster</T><rect x={96} y={44} width={62} height={27} rx={4} fill={SOFT} /><path d="M108 57H122M122 47V68" strokeWidth={3} /><path d="M110 44V28H144V44Z" fill={SOFT} /><path d="M111 35H143V43H111Z" fill={OIL} fillOpacity={0.7} stroke="none" />
    <path d="M158 58H336V146M196 58V160" stroke={OIL} strokeWidth={4} />
    <circle cx={132} cy={210} r={64} fill={FILL} fillOpacity={0.6} /><circle cx={132} cy={210} r={26} fill={SOFT} />{[0, 72, 144, 216, 288].map((d) => <circle key={d} cx={132 + 16 * Math.sin((d * Math.PI) / 180)} cy={210 - 16 * Math.cos((d * Math.PI) / 180)} r={3} fill={INK} />)}
    <path d="M168 142C200 156 214 184 210 218L184 218C186 196 178 178 156 168Z" fill={SOFT} /><path d="M164 152C188 162 200 184 198 208L186 208C186 190 178 176 158 166Z" fill={COLD} fillOpacity={0.75} />
    <circle cx={296} cy={206} r={62} strokeWidth={8} /><path d="M288 158A49 49 0 0 0 288 254L290 243A38 38 0 0 1 290 169ZM304 158A49 49 0 0 1 304 254L302 243A38 38 0 0 0 302 169Z" fill={COLD} fillOpacity={0.7} /><path d="M336 146L306 158" stroke={OIL} strokeWidth={4} /><rect x={282} y={150} width={28} height={13} rx={4} fill={SOFT} /><circle cx={296} cy={206} r={16} fill={SOFT} />
    <Go d="M274 206H262" end={[260, 206]} a={180} c={HOT} w={3} /><Go d="M318 206H330" end={[332, 206]} a={0} c={HOT} w={3} />
    <path d="M14 300H46" strokeWidth={5} /><path d="M24 298L74 268" strokeWidth={8} /><circle cx={77} cy={266} r={5} fill={HOT} stroke={HOT} />
    <L n={1} t="master cylinder" x={236} y={24} to={[150, 52]} /><L n={2} t="disc" x={34} y={176} to={[82, 196]} /><L n={3} t="pads" x={206} y={256} to={[191, 200]} /><L n={4} t="drum" x={334} y={294} to={[322, 262]} /><L n={5} t="parking brake" x={150} y={308} to={[62, 278]} /><T x={262} y={290} s={12}>blue: shoes</T>
  </Svg>
);

const Tyres = () => (
  <Svg w={372} h={236} max={540} label="A tyre's tread from the front, and a wheel with its tyre and nuts from the side">
    <rect x={18} y={38} width={108} height={186} rx={26} fill={INK} fillOpacity={0.6} /><path d="M48 40V222M72 38V224M96 40V222" stroke={SOFT} strokeWidth={7} />{Array.from({ length: 9 }, (_, i) => <path key={i} d={`M24 ${56 + i * 18}l14 7M106 ${56 + i * 18}l14 7`} stroke={SOFT} strokeWidth={3.4} />)}
    <circle cx={252} cy={130} r={94} fill={INK} fillOpacity={0.6} /><circle cx={252} cy={130} r={62} fill={FILL} /><circle cx={252} cy={130} r={54} fill={SOFT} />{[36, 108, 180, 252, 324].map((d) => <path key={d} d="M-7 -20L-10 -52H10L7 -20Z" fill={FILL} transform={`translate(252 130) rotate(${d})`} />)}<circle cx={252} cy={130} r={24} fill={FILL} />
    <path id="jhq-tyre-size" d="M179 130A73 73 0 0 1 325 130" stroke="none" /><text fontSize={15} fontWeight={700} stroke="none" style={{ fill: "var(--color-paper)", fontFamily: "var(--font-sans)" }}><textPath href="#jhq-tyre-size" startOffset="50%" textAnchor="middle">195/65R15</textPath></text>
    {[0, 72, 144, 216, 288].map((d) => <path key={d} d="M0 -5.500L4.8 -2.800V2.800L0 5.500L-4.8 2.800V-2.800Z" fill={SOFT} strokeWidth={1.4} transform={`translate(${(252 + 14.5 * Math.sin((d * Math.PI) / 180)).toFixed(1)} ${(130 - 14.5 * Math.cos((d * Math.PI) / 180)).toFixed(1)})`} />)}
    <L n={1} t="tread" x={46} y={16} to={[84, 66]} /><L n={2} t="sidewall" x={328} y={20} to={[308, 74]} /><L n={3} t="wheel" x={148} y={212} to={[206, 164]} /><L n={4} t="wheel nut" x={166} y={16} to={[252, 115]} />
  </Svg>
);

// ---------- 10 Tools, 11 measuring ----------

const Cell = ({ n, t, x, y, children }: { n: number; t: string; x: number; y: number; children: ReactNode }) => (
  <g transform={`translate(${x} ${y})`}><rect width={164} height={140} rx={8} strokeOpacity={0.3} /><g transform="translate(9 2) scale(.73)">{children}</g><L n={n} t={t} x={82} y={126} /></g>
);
const Grid = ({ label, cells }: { label: string; cells: [string, ReactNode][] }) => (
  <Svg w={340} h={444} max={460} label={label}>{cells.map(([t, c], i) => <Cell key={t} n={i + 1} t={t} x={i === 4 ? 88 : 2 + (i % 2) * 172} y={2 + Math.floor(i / 2) * 148}>{c}</Cell>)}</Svg>
);
const JACK = <><path d="M124 92L56 52L48 64L108 112Z" fill={SOFT} /><path d="M36 40H72V50H36Z" fill={FILL} /><path d="M44 50H62V60H44Z" fill={SOFT} /><path d="M10 124L22 104H92L128 84H152L184 110V124Z" fill={FILL} /><circle cx={120} cy={101} r={5} fill={SOFT} /><circle cx={34} cy={128} r={11} fill={SOFT} /><circle cx={162} cy={128} r={11} fill={SOFT} /><path d="M160 92L196 6" strokeWidth={7} /></>;
const METER = <><rect x={58} y={10} width={84} height={124} rx={10} fill={FILL} /><rect x={67} y={19} width={66} height={36} rx={3} fill={SOFT} /><T x={100} y={45} s={23} bold>12.6</T><circle cx={100} cy={90} r={20} fill={SOFT} /><path d="M100 90L89 77" stroke={HOT} strokeWidth={3.4} /><T x={76} y={76} s={14}>V</T><T x={125} y={76} s={14}>Ω</T><path d="M84 124C66 152 32 140 26 98M116 124C134 152 168 140 174 98" strokeWidth={3} /><path d="M26 98V66" strokeWidth={7} /><path d="M174 98V66" stroke={HOT} strokeWidth={7} /></>;
const Tools = () => <Grid label="Open spanner, ring spanner, torque wrench, jack and axle stand" cells={[["spanner", TOOLS.spanner], ["ring spanner", TOOLS.ring], ["torque wrench", TOOLS.torque], ["jack", JACK], ["axle stand", TOOLS.stand]]} />;
const Measuring = () => <Grid label="Vernier caliper, micrometer, dial gauge, feeler gauge and circuit tester" cells={[["vernier caliper", TOOLS.caliper], ["micrometer", TOOLS.micrometer], ["dial gauge", TOOLS.dial], ["feeler gauge", TOOLS.feeler], ["circuit tester", METER]]} />;

// ---------- 12 Fluids, and the map of the car ----------

const Car = ({ y = 0, children }: { y?: number; children?: ReactNode }) => (
  <g transform={`translate(0 ${y})`}>
    <path d="M14 140V126C14 112 24 106 48 102L96 94L134 62C140 57 148 54 158 54H232C244 54 252 57 260 65L290 94L338 102C352 105 358 114 358 128V140H322A31 31 0 0 0 260 140H118A31 31 0 0 0 56 140Z" fill={FILL} fillOpacity={0.35} />
    <path d="M110 94L142 67C145 64 149 63 154 63H190V94ZM198 63H230C240 63 246 65 252 71L274 94H198Z" fill={SOFT} fillOpacity={0.7} strokeOpacity={0.6} />{children}
    {[87, 291].map((x) => <g key={x}><circle cx={x} cy={140} r={25} fill={INK} fillOpacity={0.55} /><circle cx={x} cy={140} r={13} fill={SOFT} /></g>)}
  </g>
);
const Fluids = () => (
  <Svg w={372} h={280} max={540} label="Where the liquids are in a car: most of them in front, the fuel at the back">
    <Car y={56}>
      <rect x={48} y={108} width={34} height={24} rx={3} fill={OIL} fillOpacity={0.75} /><rect x={24} y={110} width={14} height={26} rx={2} fill={COLD} fillOpacity={0.75} /><rect x={102} y={98} width={18} height={11} rx={2} fill={HOT} fillOpacity={0.75} />
      <rect x={120} y={118} width={44} height={17} rx={4} fill={OIL} fillOpacity={0.4} /><rect x={78} y={99} width={18} height={14} rx={2} fill={GREEN} fillOpacity={0.8} /><rect x={226} y={114} width={40} height={20} rx={6} fill="#8a6fc0" fillOpacity={0.75} />
    </Car>
    <L n={2} t="coolant" x={44} y={106} to={[31, 172]} /><L n={1} t="engine oil" x={56} y={262} to={[62, 182]} /><L n={5} t="battery acid" x={86} y={64} to={[88, 160]} /><L n={3} t="brake fluid" x={176} y={26} to={[113, 158]} /><L n={4} t="gear oil" x={164} y={262} to={[142, 184]} /><L n={6} t="fuel" x={256} y={262} to={[246, 182]} />
  </Svg>
);
/** Where the first nine lessons are in the car: the numbers are the lessons'. */
const Map = () => (
  <Svg w={372} h={302} max={600} label="A car from the side, with the parts each lesson is about">
    <Car y={70}>
      <rect x={52} y={104} width={36} height={28} rx={3} fill={FILL} /><path d="M56 104V98H84V104" fill={SOFT} /><path d="M54 126H86V132H54Z" fill={OIL} fillOpacity={0.7} /><rect x={26} y={108} width={12} height={28} rx={2} fill={COLD} fillOpacity={0.7} /><rect x={98} y={99} width={18} height={13} rx={2} fill={GREEN} fillOpacity={0.8} />
      <path d="M88 122H128V134H88Z" fill={SOFT} /><path d="M128 128H282" strokeWidth={4} /><path d="M112 148H330" stroke={HOT} strokeWidth={4} /><rect x={318} y={141} width={34} height={13} rx={6} fill={SOFT} /><rect x={218} y={106} width={38} height={17} rx={5} fill="#8a6fc0" fillOpacity={0.7} />
      <path d={zig(291, 84, 118, 4, 8)} stroke={COLD} strokeWidth={3} />
    </Car>
    <path d="M279 198A17 17 0 0 1 302 197" stroke={HOT} strokeWidth={5} /><path d="M250 260L240 188" strokeWidth={1.3} /><circle cx={240} cy={188} r={2.8} fill={INK} stroke={PANEL} strokeWidth={1} />
    <L n={1} t="engine" x={98} y={26} to={[70, 170]} /><L n={2} t="oil" x={30} y={260} to={[62, 200]} /><L n={3} t="cooling" x={42} y={66} to={[31, 182]} /><L n={5} t="battery" x={178} y={26} to={[108, 173]} /><L n={6} t="clutch, gearbox" x={132} y={286} to={[112, 199]} />
    <L n={4} t="fuel, exhaust" x={250} y={260} to={[206, 219]} /><L n={7} t="suspension" x={290} y={26} to={[292, 164]} /><L n={8} t="brakes" x={334} y={66} to={[298, 199]} /><L n={9} t="tyres" x={338} y={286} to={[308, 226]} />
  </Svg>
);

// ---------- 13 Inspection ----------

const cloud = (x: number, y: number, c: string, o: number) => <path d={`M${x} ${y}a11 11 0 0 1 14 -11a14 14 0 0 1 26 2a10 10 0 0 1 4 19h-37a10 10 0 0 1 -7 -10Z`} fill={c} fillOpacity={o} />;
// Smoke and soot must look white, blue and black in the dark theme too, so they stand on a light ground.
const DAY = "#e6e0d2", BLACK = "#1f1e1c";
const Box = ({ x, y, w = 164, day, children }: { x: number; y: number; w?: number; day?: boolean; children: ReactNode }) => <g transform={`translate(${x} ${y})`}><rect width={w} height={126} rx={8} strokeOpacity={0.3} />{day && <rect x={5} y={5} width={w - 10} height={92} rx={6} fill={DAY} stroke="none" />}{children}</g>;
const Inspection = () => (
  <Svg w={340} h={398} max={460} label="Five things that tell you about a fault: smoke colour, belt, cracks, noises and the colour of the spark plug">
    <Box x={2} y={2} w={336} day><g stroke={BLACK}>{([[34, "#ffffff", "white, cold day:", "only water"], [144, "#a9bcec", "bluish white:", "oil is burning"], [252, "#33312e", "black:", "too much fuel"]] as const).map(([x, c, a, b]) => <g key={a}><path d={`M${x - 22} 34H${x + 2}V46H${x - 22}Z`} fill="#b9b2a3" />{cloud(x + 10, 36, c, 1)}<T x={x + 22} y={74} s={12} c={BLACK}>{a}</T><T x={x + 22} y={89} s={12} c={BLACK}>{b}</T></g>)}</g><L n={1} t="exhaust smoke" x={168} y={112} /></Box>
    <Box x={2} y={136}><path d="M46 26H118M46 86H118" strokeWidth={6} /><path d="M46 26A30 30 0 0 0 46 86M118 26A30 30 0 0 1 118 86" strokeWidth={6} /><circle cx={46} cy={56} r={24} fill={FILL} /><circle cx={118} cy={56} r={24} fill={FILL} /><Go d="M82 4V19" end={[82, 22]} a={90} c={HOT} w={3} /><L n={2} t="fan belt" x={82} y={112} /></Box>
    <Box x={174} y={136}><path d="M10 50C46 12 88 84 146 34L156 58C100 106 58 36 26 76Z" fill={SOFT} /><path d="M62 42L69 52L64 60M80 52L86 63L81 71M100 56L104 67L99 75" stroke={HOT} strokeWidth={2.6} /><L n={3} t="cracks" x={82} y={112} /></Box>
    <Box x={2} y={270}><circle cx={66} cy={52} r={38} fill={INK} fillOpacity={0.55} /><circle cx={66} cy={52} r={18} fill={SOFT} /><path d="M112 34C120 46 120 58 112 70M125 24C139 42 139 62 125 80" stroke={HOT} strokeWidth={3} /><L n={4} t="strange noise" x={82} y={112} /></Box>
    <Box x={174} y={270} day>{([[40, "#b98a5c", "good"], [112, "#23211e", "sooty"]] as const).map(([x, c, t]) => <g key={x} stroke={BLACK}><path d={`M${x - 9} 6H${x + 9}V24H${x + 15}V38H${x + 9}V52H${x - 9}V38H${x - 15}V24H${x - 9}Z`} fill="#ffffff" /><rect x={x - 6} y={52} width={12} height={14} fill={c} /><path d={`M${x} 66V71M${x - 9} 76H${x + 4}M${x - 9} 52V76`} strokeWidth={2.6} /><T x={x + 28} y={66} s={12} c={BLACK}>{t}</T></g>)}<L n={5} t="spark plug" x={82} y={112} /></Box>
  </Svg>
);

const ALL = { map: Map, engine: Engine, strokes: Strokes, lubrication: Lubrication, cooling: Cooling, fuel: Fuel, electric: Electric, drivetrain: Drivetrain, suspension: Suspension, brakes: Brakes, tyres: Tyres, tools: Tools, measuring: Measuring, fluids: Fluids, inspection: Inspection };
export type LessonFigureName = keyof typeof ALL;
export function LessonFigure({ name }: { name: LessonFigureName }) { const F = ALL[name]; return <F />; }

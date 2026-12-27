// Kansai-ben (mostly Osaka) course: units of explanation plus phrases, short conversations and a
// guide to melody and manners. It is its own track: nothing here is a grammar point, a word or a
// review item of the normal course (server/kansai.ts keeps its own schedule).
//
// Everything in this file was written by Claude (AI) and is labelled so in the app; it has not been
// checked by a native speaker. A card's id is the key of the learner's history: never rename one.

/** hear: worth understanding, but not worth saying (rough, old-fashioned, or another area's). */
export type KansaiUse = "say" | "hear";

export interface KansaiCard {
  id: string;
  k: string;        // Kansai
  r: string;        // its reading, in kana
  s: string;        // the same thing in standard Japanese
  e: string;        // English
  n?: string;       // note
  use: KansaiUse;
}
export interface KansaiPoint { title: string; body: string; rows?: [standard: string, kansai: string][] }
export interface KansaiUnit { id: string; title: string; jp: string; intro: string; points: KansaiPoint[]; cards: KansaiCard[] }
export interface TalkLine { who: "A" | "B"; k: string; r: string; s: string; e: string }
export interface KansaiTalk { id: string; title: string; scene: string; a: string; b: string; lines: TalkLine[] }

const c = (id: string, k: string, r: string, s: string, e: string, n?: string): KansaiCard => ({ id, k, r, s, e, ...(n ? { n } : {}), use: "say" });
const h = (id: string, k: string, r: string, s: string, e: string, n?: string): KansaiCard => ({ ...c(id, k, r, s, e, n), use: "hear" });

export const KANSAI_UNITS: KansaiUnit[] = [
  {
    id: "ya", title: "や instead of だ", jp: "〜や",
    intro: "The quickest change to make, and it is in almost every sentence: where standard Japanese has だ, Kansai has や.",
    points: [
      {
        title: "Swap だ for や everywhere it appears",
        body: "や follows nouns and な-adjectives, exactly like だ. Everything built on だ changes with it. As in standard Japanese, it doesn't go straight after an い-adjective (高いや is wrong), but やろ and やったら can follow anything: 高いやろ.",
        rows: [["学生だ", "学生や"], ["学生だった", "学生やった"], ["学生だろう", "学生やろ"], ["学生だから", "学生やから"], ["学生だったら", "学生やったら"], ["学生だけど", "学生やけど"]],
      },
      { title: "Polite speech keeps です", body: "With teachers, staff and people you've just met, です and ます are normal in Osaka too. Most people keep the polite endings and only the melody and a few words change." },
    ],
    cards: [
      c("ya-gakusei", "学生や。", "がくせいや", "学生だ。", "I'm a student."),
      c("ya-yasumi", "今日は休みや。", "きょうはやすみや", "今日は休みだ。", "I'm off today."),
      c("ya-honma", "ほんまや。", "ほんまや", "本当だ。", "It's true. / Oh, you're right.", "ほんま is 本当. Also said when you notice something someone pointed out."),
      c("ya-suki", "これ、好きや。", "これすきや", "これ、好きだ。", "I like this."),
      c("ya-ame", "昨日は雨やった。", "きのうはあめやった", "昨日は雨だった。", "It was raining yesterday."),
      c("ya-daijoubu", "たぶん大丈夫やろ。", "たぶんだいじょうぶやろ", "たぶん大丈夫だろう。", "It'll probably be fine."),
      c("ya-hima", "暇やったら遊ぼ。", "ひまやったらあそぼ", "暇だったら遊ぼう。", "Let's hang out if you're free.", "The long う of 遊ぼう is often cut short: 遊ぼ, 行こ, 食べよ."),
      c("ya-kara", "雨やから、やめとこ。", "あめやからやめとこ", "雨だから、やめておこう。", "It's raining, so let's not."),
      c("ya-kedo", "好きやけど、高いな。", "すきやけどたかいな", "好きだけど、高いな。", "I like it, but it's expensive."),
    ],
  },
  {
    id: "nen", title: "ねん: telling someone something", jp: "〜ねん / 〜やねん",
    intro: "ねん is the sound most people think of as Kansai-ben. It does the job of standard んだ / のだ: you are explaining, sharing or stressing something about yourself or the situation.",
    points: [
      {
        title: "How to attach it",
        body: "Put ねん after the plain form of a verb or い-adjective. After a noun or な-adjective it is やねん. A verb ending in る usually turns the る into ん before it.",
        rows: [["行くんだ", "行くねん"], ["眠いんだ", "眠いねん"], ["学生なんだ", "学生やねん"], ["食べるんだ", "食べんねん / 食べるねん"], ["しているんだ", "してんねん / してるねん"]],
      },
      { title: "Careful in questions", body: "With a question word, ねん sounds like a challenge: 何してんねん！ is 'What do you think you're doing?'. To simply ask, use 何してんの？ or 何してん？ (unit 6)." },
      { title: "Not for the past", body: "ねん doesn't follow た. た + ねん becomes てん: 行ってん (unit 6)." },
    ],
    cards: [
      c("nen-nemui", "めっちゃ眠いねん。", "めっちゃねむいねん", "すごく眠いんだ。", "I'm so sleepy."),
      c("nen-test", "明日テストやねん。", "あしたてすとやねん", "明日テストなんだ。", "I've got a test tomorrow."),
      c("nen-sumu", "大阪に住んでんねん。", "おおさかにすんでんねん", "大阪に住んでいるんだ。", "I live in Osaka."),
      c("nen-ryuugakusei", "留学生やねん。", "りゅうがくせいやねん", "留学生なんだ。", "I'm an international student."),
      c("nen-benkyou", "日本語、勉強してんねん。", "にほんごべんきょうしてんねん", "日本語を勉強しているんだ。", "I'm studying Japanese.", "を is dropped even more than in Tokyo."),
      c("nen-suki", "たこ焼き、好きやねん。", "たこやきすきやねん", "たこ焼きが好きなんだ。", "I love takoyaki."),
      c("nen-iku", "今から行くねん。", "いまからいくねん", "今から行くんだ。", "I'm going now."),
      c("nen-onaka", "お腹すいてんねん。", "おなかすいてんねん", "お腹がすいているんだ。", "I'm hungry."),
      c("nen-baito", "今日バイトあんねん。", "きょうばいとあんねん", "今日バイトがあるんだ。", "I've got work today.", "ある + ねん → あんねん."),
    ],
  },
  {
    id: "hen", title: "へん: the negative", jp: "〜へん / 〜ん",
    intro: "Standard ない on verbs becomes へん, or just ん. Both are everyday Osaka speech.",
    points: [
      {
        title: "Making it",
        body: "Take the ない-form and replace ない with へん. In Osaka you'll also hear the え-sound version for the same meaning: 書けへん can mean 'don't write', not only 'can't write'. Very short verbs stretch a vowel. For the past, add かった.",
        rows: [["行かない", "行かへん / 行けへん"], ["食べない", "食べへん"], ["見ない", "見いひん / 見えへん"], ["寝ない", "寝えへん"], ["しない", "せえへん"], ["来ない", "けえへん"], ["行かなかった", "行かへんかった / 行かんかった"]],
      },
      { title: "ん is stronger and shorter", body: "知らん, いらん and わからん are the usual forms of these verbs, and sound blunt but not rude among friends. わからへん is softer than わからん." },
    ],
    cards: [
      c("hen-wakaru", "わからへん。", "わからへん", "わからない。", "I don't know. / I don't get it."),
      c("hen-taberu", "朝ごはんは食べへん。", "あさごはんはたべへん", "朝ごはんは食べない。", "I don't eat breakfast."),
      c("hen-iku", "今日は行かへん。", "きょうはいかへん", "今日は行かない。", "I'm not going today."),
      c("hen-kuru", "誰もけえへん。", "だれもけえへん", "誰も来ない。", "Nobody's coming.", "来る → けえへん in Osaka; Kyoto says きいひん, and younger people also こーへん."),
      c("hen-suru", "そんなことせえへんで。", "そんなことせえへんで", "そんなことしないよ。", "I wouldn't do that."),
      c("hen-miru", "テレビはあんまり見いひん。", "てれびはあんまりみいひん", "テレビはあまり見ない。", "I don't watch much TV."),
      c("hen-ikahenkatta", "昨日は行かへんかった。", "きのうはいかへんかった", "昨日は行かなかった。", "I didn't go yesterday."),
      c("hen-shiran", "全然知らんかった。", "ぜんぜんしらんかった", "全然知らなかった。", "I had no idea."),
      c("hen-iran", "袋、いらんで。", "ふくろいらんで", "袋、いらないよ。", "I don't need a bag.", "To a shop clerk, say 袋いりません."),
      c("hen-kamahen", "かまへんで。", "かまへんで", "かまわないよ。", "I don't mind. / It's no problem.", "Slightly older and warm. 全然ええよ is common too."),
      h("hen-arahen", "お金あらへん。", "おかねあらへん", "お金がない。", "I have no money.", "Older speakers. Younger people mostly say お金ないねん."),
    ],
  },
  {
    id: "akan", title: "あかん: no good, mustn't, have to", jp: "あかん / 〜なあかん",
    intro: "あかん covers だめ, いけない and ならない, so one word gives you 'no', 'you can't' and 'I have to'.",
    points: [
      {
        title: "Three patterns to know",
        body: "たら + あかん forbids. な + あかん, on the ない-form without い, says you must. ても + ええ gives permission; ええ is いい.",
        rows: [["だめだ", "あかん"], ["食べてはいけない", "食べたらあかん"], ["行かなければならない", "行かなあかん"], ["しなければならない", "せなあかん / しなあかん"], ["食べてもいい", "食べてもええ"], ["食べなくてもいい", "食べんでもええ"]],
      },
      { title: "Tone", body: "あかん is not rude in itself. Its polite form is あきません, though with teachers だめです is just as good." },
    ],
    cards: [
      c("akan", "あかん！", "あかん", "だめだ！", "No! / That's no good!"),
      c("akan-sore", "それはあかんで。", "それはあかんで", "それはだめだよ。", "You can't do that."),
      c("akan-taberu", "まだ食べたらあかんで。", "まだたべたらあかんで", "まだ食べてはいけないよ。", "You can't eat it yet."),
      c("akan-kaeru", "もう帰らなあかん。", "もうかえらなあかん", "もう帰らなければならない。", "I have to go home now."),
      c("akan-okiru", "明日、早よ起きなあかんねん。", "あしたはよおきなあかんねん", "明日、早く起きなければならないんだ。", "I have to get up early tomorrow."),
      c("akan-shukudai", "宿題せなあかん。", "しゅくだいせなあかん", "宿題をしなければならない。", "I have to do my homework."),
      c("akan-ee", "ここ座ってもええ？", "ここすわってもええ", "ここに座ってもいい？", "Is it OK if I sit here?"),
      c("akan-eeyo", "ええよ。", "ええよ", "いいよ。", "Sure."),
      c("akan-muri", "無理せんでええで。", "むりせんでええで", "無理しなくていいよ。", "You don't have to push yourself."),
      c("akan-mou", "もうあかん、疲れた。", "もうあかんつかれた", "もうだめだ、疲れた。", "I'm done, I'm exhausted."),
      h("akan-akimahen", "それはあきまへんなあ。", "それはあきまへんなあ", "それはだめですねえ。", "I'm afraid that won't do.", "Old-style polite. You'll meet it in comedy and from older shopkeepers."),
    ],
  },
  {
    id: "chau", title: "ちゃう: wrong, different, isn't it?", jp: "ちゃう",
    intro: "ちゃう is 違う, and it also replaces じゃない. It has three jobs, all common.",
    points: [
      {
        title: "Three uses",
        body: "On its own it means 'no' or 'that's wrong'. After a noun it means 'is not'. At the end of a question, んちゃう？ means 'I think it's probably …, don't you?'.",
        rows: [["違うよ", "ちゃうで"], ["学生じゃない", "学生ちゃう"], ["いいんじゃない？", "ええんちゃう？"], ["高いんじゃないかな", "高いんちゃうかな"]],
      },
      { title: "Don't mix it up with ～ちゃう", body: "Tokyo 食べちゃう ('end up eating') is a different word. Osaka uses 食べてまう for that (unit 8)." },
    ],
    cards: [
      c("chau", "ちゃうちゃう、そっちちゃう。", "ちゃうちゃうそっちちゃう", "違う違う、そっちじゃない。", "No, no, not that way."),
      c("chau-sore", "それ、ちゃうで。", "それちゃうで", "それ、違うよ。", "That's not right."),
      c("chau-nihonjin", "日本人ちゃうで。", "にほんじんちゃうで", "日本人じゃないよ。", "I'm not Japanese."),
      c("chau-tanaka", "あれ、田中さんちゃう？", "あれたなかさんちゃう", "あれ、田中さんじゃない？", "Isn't that Tanaka?"),
      c("chau-een", "ええんちゃう？", "ええんちゃう", "いいんじゃない？", "Sounds good, doesn't it?", "Depending on tone, also 'I guess it's fine'."),
      c("chau-takai", "それ、高いんちゃう？", "それたかいんちゃう", "それ、高いんじゃない？", "Isn't that expensive?"),
      c("chau-neteru", "まだ寝てるんちゃうかな。", "まだねてるんちゃうかな", "まだ寝ているんじゃないかな。", "He's probably still asleep, I think."),
      c("chau-wazato", "わざとちゃうねん。", "わざとちゃうねん", "わざとじゃないんだ。", "I didn't do it on purpose."),
      c("chau-masu", "あ、ちゃいます。", "あちゃいます", "あ、違います。", "Oh, no, that's not it. (polite)", "Fine with staff and older students."),
    ],
  },
  {
    id: "ten", title: "てん and asking questions", jp: "〜てん / 〜ん？",
    intro: "How to say what happened, and how to ask without sounding like you're starting a fight.",
    points: [
      {
        title: "てん: telling what happened",
        body: "た + ねん is said てん (or でん after ん). It is the standard たんだ: you're telling a story, not just stating a fact.",
        rows: [["行ったんだ", "行ってん"], ["飲んだんだ", "飲んでん"], ["おいしかったんだ", "おいしかってん"], ["雨だったんだ", "雨やってん"]],
      },
      {
        title: "Asking: end in ん or の",
        body: "Standard の？ is often just ん？. Rising 何してん？ is a normal friendly question. Only the melody separates 'you did?' from 'I did', so listen for the rise.",
        rows: [["何してるの？", "何してん？ / 何してんの？"], ["どこ行くの？", "どこ行くん？"], ["食べたの？", "食べたん？"], ["学生なの？", "学生なん？"]],
      },
    ],
    cards: [
      c("ten-kyoto", "昨日、京都行ってん。", "きのうきょうといってん", "昨日、京都に行ったんだ。", "I went to Kyoto yesterday."),
      c("ten-sensei", "先生に聞いてん。", "せんせいにきいてん", "先生に聞いたんだ。", "I asked the teacher."),
      c("ten-oishii", "めっちゃおいしかってん。", "めっちゃおいしかってん", "すごくおいしかったんだ。", "It was really good."),
      c("ten-nani", "今、何してん？", "いまなにしてん", "今、何してるの？", "What are you up to?"),
      c("ten-doko", "どこ行くん？", "どこいくん", "どこ行くの？", "Where are you going?"),
      c("ten-doushita", "どうしたん？", "どうしたん", "どうしたの？", "What's wrong? / What happened?", "Older: どないしたん？"),
      c("ten-tabeta", "もう食べたん？", "もうたべたん", "もう食べたの？", "Have you eaten already?"),
      c("ten-nande", "なんでけえへんかったん？", "なんでけえへんかったん", "どうして来なかったの？", "Why didn't you come?"),
      c("ten-dare", "誰と行ったん？", "だれといったん", "誰と行ったの？", "Who did you go with?"),
      c("ten-nan", "そうなん？", "そうなん", "そうなの？", "Really? / Is that so?"),
      h("ten-nenq", "何してんねん！", "なにしてんねん", "何してるんだよ！", "What do you think you're doing?!", "ねん with a question word scolds or teases. Friendly between friends, sharp with strangers."),
    ],
  },
  {
    id: "endings", title: "Sentence endings", jp: "やん・で・わ・な・やろ",
    intro: "Endings carry the feeling in Kansai conversation. Get these right and even simple sentences sound natural.",
    points: [
      {
        title: "What each one does",
        body: "で tells someone something they don't know. やん points out something you both can see, or shows mild surprise. な shares a feeling. わ, said with a falling tone, states a decision or feeling, and men use it as much as women.",
        rows: [["おいしいよ", "おいしいで"], ["いいじゃない", "ええやん"], ["言ったじゃないか", "言うたやんか"], ["寒いね", "寒いな"], ["もう帰るよ", "もう帰るわ"], ["そうでしょ？", "そうやろ？"], ["そうだよね？", "そうやんな？"]],
      },
      { title: "で is not the て-form", body: "行くで is 'I'm going' or 'let's go!', not 'by going'. It never sounds rude, unlike ぞ." },
    ],
    cards: [
      c("end-eeyan", "ええやん！", "ええやん", "いいじゃない！", "Nice! / That's great!"),
      c("end-niau", "めっちゃ似合ってるやん。", "めっちゃにあってるやん", "すごく似合ってるじゃない。", "That really suits you!"),
      c("end-iuta", "昨日、言うたやんか。", "きのういうたやんか", "昨日、言ったじゃないか。", "I told you yesterday!", "言う → 言うた is the older sound change; 言った is heard as well."),
      c("end-umai", "これ、うまいで。", "これうまいで", "これ、おいしいよ。", "This is good, you know."),
      c("end-ikude", "ほな、行くで！", "ほないくで", "じゃあ、行くよ！", "Right, let's go!"),
      c("end-samui", "今日、寒いなあ。", "きょうさむいなあ", "今日、寒いねえ。", "It's cold today, isn't it?"),
      c("end-tenki", "ええ天気やな。", "ええてんきやな", "いい天気だね。", "Nice weather."),
      c("end-kaeru", "もう帰るわ。", "もうかえるわ", "もう帰るよ。", "I'm heading home.", "Falling tone. This is not the rising, feminine わ of old Tokyo speech."),
      c("end-tanoshii", "今日は楽しかったわ。", "きょうはたのしかったわ", "今日は楽しかったよ。", "I had fun today."),
      c("end-yaro", "めっちゃうまいやろ？", "めっちゃうまいやろ", "すごくおいしいでしょ？", "Really good, right?"),
      c("end-yanna", "明日、休みやんな？", "あしたやすみやんな", "明日、休みだよね？", "Tomorrow's a day off, right?"),
      h("end-yanke", "めっちゃええやんけ。", "めっちゃええやんけ", "すごくいいじゃないか。", "That's damn good.", "Rough and masculine. Understand it, but use やん."),
    ],
  },
  {
    id: "temouta", title: "てもうた, たる, とく", jp: "〜てもうた / 〜たる",
    intro: "Short forms for 'oh no, I did it', 'I'll do it for you' and 'I'll get that done'.",
    points: [
      {
        title: "The short forms",
        body: "てしまう becomes てまう, past てもうた. てやる becomes たる. In Osaka たる is friendly between equals, but don't use it to a teacher.",
        rows: [["忘れてしまった", "忘れてもうた"], ["飲んでしまった", "飲んでもうた"], ["教えてあげるよ", "教えたるわ"], ["貸してあげようか", "貸したろか"], ["予約しておくね", "予約しとくわ"], ["もらった", "もろた / もらった"]],
      },
      { title: "買うた, もろた", body: "Verbs in う have an older past: 買うた (こうた), 言うた (ゆうた), もろた. You'll hear them all the time, especially 言うた. The standard forms are never wrong." },
    ],
    cards: [
      c("temo-wasureru", "宿題、忘れてもうた。", "しゅくだいわすれてもうた", "宿題を忘れてしまった。", "I forgot my homework."),
      c("temo-nebou", "寝坊してもうた！", "ねぼうしてもうた", "寝坊してしまった！", "I overslept!"),
      c("temo-zenbu", "全部食べてもうた。", "ぜんぶたべてもうた", "全部食べてしまった。", "I ate it all."),
      c("temo-densha", "電車、行ってもうたわ。", "でんしゃいってもうたわ", "電車、行ってしまったよ。", "The train's gone."),
      c("temo-oshieru", "教えたるわ。", "おしえたるわ", "教えてあげるよ。", "I'll teach you. / I'll tell you."),
      c("temo-kasu", "傘、貸したろか？", "かさかしたろか", "傘、貸してあげようか？", "Want me to lend you an umbrella?"),
      c("temo-yoyaku", "店、予約しとくわ。", "みせよやくしとくわ", "店、予約しておくよ。", "I'll book the restaurant."),
      c("temo-oku", "そこ置いといて。", "そこおいといて", "そこに置いておいて。", "Just leave it there."),
      c("temo-kau", "飲み物、買うてきたで。", "のみものこうてきたで", "飲み物、買ってきたよ。", "I got us some drinks.", "買うて is read こうて. 買ってきたで is fine too."),
      c("temo-morau", "これ、友達にもろてん。", "これともだちにもろてん", "これ、友達にもらったんだ。", "A friend gave me this."),
      h("temo-yoru", "あいつ、また遅刻しよった。", "あいつまたちこくしよった", "あいつ、また遅刻しやがった。", "He went and was late again.", "よる looks down on whoever did it, or grumbles at them."),
    ],
  },
  {
    id: "requests", title: "Asking and telling people", jp: "〜てや / 〜んといて / 〜や",
    intro: "Requests, warnings and gentle orders, from 'could you …?' to 'don't!'.",
    points: [
      {
        title: "Asking for something, and asking someone not to",
        body: "てくれへん？ is the friendly 'could you?'. Adding や to て makes a request livelier. 'Please don't' is んといて, on the ない-form.",
        rows: [["教えてくれない？", "教えてくれへん？"], ["待ってよ", "待ってや"], ["言わないで", "言わんといて"], ["しないで", "せんといて"]],
      },
      {
        title: "Gentle orders",
        body: "The ます-stem alone, or with や, tells someone to do something in a caring way, like なさい without the stiffness. One-beat stems are stretched: しいや, 見いや.",
        rows: [["食べなさい", "食べや"], ["気をつけなさい", "気ぃつけや"], ["早くしなさい", "早よしいや"], ["食べてみて", "食べてみ"]],
      },
      { title: "A trap: 言いな", body: "In Tokyo 食べな is short for 食べなさい, 'eat!'. In Osaka the ます-stem + な, with the right melody, can mean the opposite: そんなこと言いな is 'don't say that'. Mostly older speakers." },
    ],
    cards: [
      c("req-matte", "ちょっと待ってや。", "ちょっとまってや", "ちょっと待ってよ。", "Hang on a second."),
      c("req-oshiete", "これ、教えてくれへん？", "これおしえてくれへん", "これ、教えてくれない？", "Could you explain this to me?"),
      c("req-shashin", "写真撮ってくれへん？", "しゃしんとってくれへん", "写真撮ってくれない？", "Could you take a photo?", "To a stranger: 写真撮ってもらえませんか。"),
      c("req-sawaru", "それ、触らんといて。", "それさわらんといて", "それ、触らないで。", "Don't touch that."),
      c("req-iu", "誰にも言わんといてや。", "だれにもいわんといてや", "誰にも言わないでよ。", "Don't tell anyone, OK?"),
      c("req-kinisuru", "気にせんといて。", "きにせんといて", "気にしないで。", "Don't worry about it."),
      c("req-tabeya", "ちゃんと食べや。", "ちゃんとたべや", "ちゃんと食べなさいね。", "Make sure you eat properly."),
      c("req-kiotsuke", "気ぃつけてな。", "きいつけてな", "気をつけてね。", "Take care.", "One-beat words are stretched in Kansai: 気ぃ, 目ぇ, 手ぇ, 木ぃ."),
      c("req-tabetemi", "これ、食べてみ。", "これたべてみ", "これ、食べてみて。", "Here, try this."),
      c("req-shiiya", "ゆっくりしいや。", "ゆっくりしいや", "ゆっくりしなさいね。", "Take it easy. / Get some rest."),
      c("req-tetsudau", "ちょっと手伝ってもらってもええ？", "ちょっとてつだってもらってもええ", "ちょっと手伝ってもらってもいい？", "Would you mind helping me?"),
      h("req-iina", "そんなこと言いな。", "そんなこといいな", "そんなこと言わないで。", "Don't say things like that.", "Looks like Tokyo's 'say it!', but means the opposite. Mostly older speakers."),
    ],
  },
  {
    id: "adjectives", title: "Adjectives", jp: "高ない・ようなる",
    intro: "Kansai likes to drop the く from adjectives, and いい is ええ.",
    points: [
      {
        title: "Dropping く",
        body: "Before ない and なる the く often disappears. Older speakers stretch the vowel instead (高うない). The full forms are also fine.",
        rows: [["高くない", "高ない"], ["おいしくない", "おいしない"], ["寒くなる", "寒なる"], ["楽しくなってきた", "楽しなってきた"], ["おもしろくない", "おもんない"]],
      },
      {
        title: "ええ and よう",
        body: "いい is ええ before a noun or at the end. Its past is still よかった, not ええかった. よく is よう, and 早く is 早よ.",
        rows: [["いい人", "ええ人"], ["よくない", "ようない"], ["よくわからない", "ようわからん"], ["早く行こう", "早よ行こ"]],
      },
    ],
    cards: [
      c("adj-takanai", "そんな高ないで。", "そんなたかないで", "そんなに高くないよ。", "It's not that expensive."),
      c("adj-samunai", "全然寒ないで。", "ぜんぜんさむないで", "全然寒くないよ。", "It's not cold at all."),
      c("adj-oishinai", "これ、あんまりおいしないな。", "これあんまりおいしないな", "これ、あまりおいしくないね。", "This isn't very good."),
      c("adj-omonnai", "あの映画、おもんなかったわ。", "あのえいがおもんなかったわ", "あの映画、おもしろくなかったよ。", "That film was boring."),
      c("adj-hayo", "早よ行こ！", "はよいこ", "早く行こう！", "Come on, let's go!"),
      c("adj-you", "ようわからん。", "ようわからん", "よくわからない。", "I don't really get it."),
      c("adj-youshitteru", "よう知ってるなあ。", "ようしってるなあ", "よく知ってるねえ。", "You really know your stuff."),
      c("adj-samunatta", "急に寒なったな。", "きゅうにさむなったな", "急に寒くなったね。", "It got cold all of a sudden."),
      c("adj-tanoshi", "なんか楽しなってきた。", "なんかたのしなってきた", "なんか楽しくなってきた。", "This is starting to be fun."),
      c("adj-eehito", "あの人、めっちゃええ人やで。", "あのひとめっちゃええひとやで", "あの人、すごくいい人だよ。", "He's a really nice person."),
      h("adj-atsuu", "暑うてかなわんわ。", "あつうてかなわんわ", "暑くてたまらないよ。", "This heat is unbearable.", "The stretched 暑うて is older; かなわん means 'I can't stand it'."),
    ],
  },
  {
    id: "haru", title: "はる: everyday respect", jp: "〜はる",
    intro: "はる is a light, friendly honorific for talking about other people. Standard Japanese has nothing this easy, and it makes you sound considerate rather than stiff.",
    points: [
      {
        title: "Making it",
        body: "In Osaka it usually goes on the ます-stem: 行きはる. Kyoto puts it on the ない-stem: 行かはる. With ている it is てはる, the form you'll hear most. いる itself becomes いてはる.",
        rows: [["帰った", "帰りはった"], ["何をしているんですか", "何してはるんですか"], ["いらっしゃいますか", "いてはりますか"], ["言っていた", "言うてはった"]],
      },
      { title: "Who it's for", body: "Teachers, older people, customers, a friend's family, a stranger you're talking about. Never yourself. Don't add it to verbs that are already honorific, such as いらっしゃる. In Kyoto it stretches to almost anyone, even babies and pets." },
    ],
    cards: [
      c("haru-kita", "先生、来はったで。", "せんせいきはったで", "先生、いらっしゃったよ。", "The teacher's here."),
      c("haru-kaetta", "田中さん、もう帰りはりました。", "たなかさんもうかえりはりました", "田中さんは、もう帰られました。", "Tanaka has already gone home."),
      c("haru-nani", "何してはるんですか？", "なにしてはるんですか", "何をなさっているんですか？", "What are you doing? (polite, friendly)", "Also how people ask 'What do you do?' (your job)."),
      c("haru-doko", "どこ行きはるんですか？", "どこいきはるんですか", "どちらへ行かれるんですか？", "Where are you off to?"),
      c("haru-iteharu", "山田先生、いてはりますか？", "やまだせんせいいてはりますか", "山田先生、いらっしゃいますか？", "Is Professor Yamada in?"),
      c("haru-kazoku", "お母さん、元気にしてはる？", "おかあさんげんきにしてはる", "お母さん、元気にしていらっしゃる？", "Is your mum doing well?"),
      c("haru-iuteharu", "先生がそう言うてはったで。", "せんせいがそういうてはったで", "先生がそうおっしゃっていたよ。", "That's what the teacher said."),
      c("haru-matsu", "あの人、誰か待ってはるんかな。", "あのひとだれかまってはるんかな", "あの人、誰か待っていらっしゃるのかな。", "I wonder if that person's waiting for someone."),
      h("haru-kyoto", "先生が言わはったし。", "せんせいがいわはったし", "先生がおっしゃったから。", "Because the teacher said so.", "Kyoto: はる on the ない-stem, and し for 'because'."),
      h("haru-neko", "猫が寝てはる。", "ねこがねてはる", "猫が寝ている。", "The cat's asleep.", "Kyoto uses はる very widely, with affection."),
    ],
  },
  {
    id: "cant", title: "Can't", jp: "〜られへん / よう〜ん",
    intro: "Osaka has two kinds of 'can't': circumstances won't let you, and you just can't bring yourself to.",
    points: [
      {
        title: "れへん / られへん: it isn't possible",
        body: "Put れへん on the ない-stem of a godan verb, and られへん (or れへん) on an ichidan verb. Because 行けへん can also mean 'won't go', 行かれへん is the clear way to say 'can't go'.",
        rows: [["行けない", "行かれへん"], ["読めない", "読まれへん"], ["食べられない", "食べられへん / 食べれへん"], ["できない", "できひん / でけへん"], ["行けなかった", "行かれへんかった"]],
      },
      {
        title: "よう〜ん: I can't bring myself to",
        body: "よう before a verb in ん or へん says you lack the nerve, skill or stomach for it. Tokyo has no single word for this.",
        rows: [["(怖くて)食べられない", "よう食べん"], ["(とても)言えない", "よう言わん"]],
      },
    ],
    cards: [
      c("cant-iku", "ごめん、明日行かれへんわ。", "ごめんあしたいかれへんわ", "ごめん、明日行けないよ。", "Sorry, I can't make it tomorrow."),
      c("cant-yomu", "この漢字、読まれへん。", "このかんじよまれへん", "この漢字、読めない。", "I can't read this kanji."),
      c("cant-neru", "昨日、全然寝られへんかった。", "きのうぜんぜんねられへんかった", "昨日、全然寝られなかった。", "I couldn't sleep at all last night."),
      c("cant-shinjiru", "信じられへん！", "しんじられへん", "信じられない！", "I can't believe it!"),
      c("cant-dekiru", "まだうまくできひんねん。", "まだうまくできひんねん", "まだうまくできないんだ。", "I can't do it well yet."),
      c("cant-kikoeru", "ごめん、よう聞こえへん。", "ごめんようきこえへん", "ごめん、よく聞こえない。", "Sorry, I can't hear you well.", "Here よう is just よく."),
      c("cant-taberu", "辛すぎて、もう食べられへん。", "からすぎてもうたべられへん", "辛すぎて、もう食べられない。", "It's too spicy, I can't eat any more."),
      c("cant-youtaberu", "納豆はよう食べんわ。", "なっとうはようたべんわ", "納豆は(苦手で)食べられないよ。", "I just can't stomach natto."),
      c("cant-youiu", "そんなこと、よう言わんわ。", "そんなことよういわんわ", "そんなこと、とても言えないよ。", "I could never say something like that."),
    ],
  },
  {
    id: "replies", title: "Replies and connectors", jp: "せやな・ほな・ほんで",
    intro: "The small words that keep a conversation going. Use a few of these and people relax around you.",
    points: [
      {
        title: "そう becomes せ or そ",
        body: "そうだ is そうや, せや or そや. それで becomes ほんで, and それなら / じゃあ becomes ほな or ほんなら.",
        rows: [["そうだね", "せやな / そうやな"], ["そうなんだよ", "せやねん / そうやねん"], ["だけど", "せやけど / やけど"], ["だから", "せやから / やから"], ["それで", "ほんで"], ["じゃあ", "ほな / ほんなら"]],
      },
      { title: "し for a loose 'because'", body: "Many Kansai speakers end a reason with し: もう遅いし、帰るわ. It's lighter than から. The textbook さかい is now mostly heard from older people." },
    ],
    cards: [
      c("rep-seyana", "せやな。", "せやな", "そうだね。", "Yeah. / True."),
      c("rep-seyanen", "せやねん。", "せやねん", "そうなんだよ。", "Exactly. / Yeah, that's right."),
      c("rep-seyakedo", "せやけど、高いやん。", "せやけどたかいやん", "だけど、高いじゃない。", "But it's expensive."),
      c("rep-hona", "ほな、また明日。", "ほなまたあした", "じゃあ、また明日。", "Right, see you tomorrow."),
      c("rep-honde", "ほんで、どうなったん？", "ほんでどうなったん", "それで、どうなったの？", "So what happened?"),
      c("rep-honnara", "ほんなら、行こか。", "ほんならいこか", "じゃあ、行こうか。", "Shall we go, then?"),
      c("rep-seyakara", "せやから言うたやん。", "せやからいうたやん", "だから言ったじゃない。", "That's why I told you."),
      c("rep-honma", "ほんまに？", "ほんまに", "本当に？", "Really?"),
      c("rep-shi", "もう遅いし、帰るわ。", "もうおそいしかえるわ", "もう遅いから、帰るよ。", "It's late, so I'm heading home."),
      c("rep-konnan", "こんなん、初めてや。", "こんなんはじめてや", "こんなの、初めてだ。", "I've never seen anything like it.", "こんなの → こんなん, そんなの → そんなん."),
      h("rep-sakai", "もう遅いさかい、帰るわ。", "もうおそいさかいかえるわ", "もう遅いから、帰るよ。", "It's late, so I'll go home.", "さかい is old-fashioned; textbooks and dramas love it."),
    ],
  },
  {
    id: "words", title: "Everyday words", jp: "日常のことば",
    intro: "Words that differ from the standard, including some that look familiar but mean something else.",
    points: [
      {
        title: "False friends",
        body: "なおす is 'put away' as well as 'fix'. If your flatmate says 直しといて about the plates, nothing is broken. えらい can mean 'very', and かしこい is often said to a well-behaved child.",
        rows: [["片付ける", "なおす"], ["捨てる", "ほかす / ほる"], ["いくら？", "なんぼ？"], ["たくさん", "ぎょうさん / ようけ"], ["(人が)いる", "おる"], ["新品", "さら"], ["鳥肌", "さぶいぼ"], ["画びょう", "押しピン"]],
      },
    ],
    cards: [
      c("w-naosu", "これ、棚になおしといて。", "これたなになおしといて", "これ、棚に片付けておいて。", "Put this away on the shelf."),
      c("w-hokasu", "ゴミ、ほかしといて。", "ごみほかしといて", "ゴミ、捨てておいて。", "Throw the rubbish out."),
      c("w-nanbo", "これ、なんぼ？", "これなんぼ", "これ、いくら？", "How much is this?", "In a normal shop, いくらですか is safer. なんぼ fits markets and friends."),
      c("w-yooke", "ようけ食べたなあ。", "ようけたべたなあ", "たくさん食べたねえ。", "We ate a lot!"),
      c("w-oru", "今、家におるで。", "いまいえにおるで", "今、家にいるよ。", "I'm at home now.", "In Kansai おる isn't humble; it's just いる."),
      c("w-nukui", "この部屋、ぬくいな。", "このへやぬくいな", "この部屋、暖かいね。", "This room's nice and warm."),
      c("w-ka", "蚊にかまれた。", "かにかまれた", "蚊に刺された。", "I got bitten by a mosquito."),
      c("w-sabuibo", "さぶいぼ立ったわ。", "さぶいぼたったわ", "鳥肌が立ったよ。", "I got goosebumps."),
      c("w-chokeru", "ちょけんといて。", "ちょけんといて", "ふざけないで。", "Stop messing about."),
      c("w-konde", "今日、えらい混んでるな。", "きょうえらいこんでるな", "今日、すごく混んでるね。", "It's awfully crowded today."),
      h("w-gyousan", "人、ぎょうさんおるなあ。", "ひとぎょうさんおるなあ", "人、たくさんいるねえ。", "There are so many people.", "Mostly older speakers now; ようけ or めっちゃ are more usual."),
      h("w-sara", "これ、さらやで。", "これさらやで", "これ、新品だよ。", "This is brand new."),
      h("w-motorpool", "モータープール", "もーたーぷーる", "駐車場", "car park", "You'll see it on signs around Osaka."),
    ],
  },
  {
    id: "feelings", title: "Feelings and emphasis", jp: "めっちゃ・しんどい",
    intro: "Say how you feel, and turn up the volume.",
    points: [
      {
        title: "Very, really, extremely",
        body: "めっちゃ is everywhere, and むっちゃ is the same. ほんま before an adjective works like 本当に. ごっつい and めっさ sound rough or dated.",
        rows: [["すごくおもしろい", "めっちゃおもろい"], ["本当に疲れた", "ほんま疲れた"], ["仕方ない", "しゃあない"], ["つらい・疲れた", "しんどい"], ["くだらない", "しょうもない"]],
      },
    ],
    cards: [
      c("f-omoroi", "あいつ、めっちゃおもろいで。", "あいつめっちゃおもろいで", "あいつ、すごくおもしろいよ。", "He's hilarious.", "おもろい is high praise in Osaka."),
      c("f-shindoi", "今日、ちょっとしんどいねん。", "きょうちょっとしんどいねん", "今日、ちょっと体がつらいんだ。", "I'm not feeling great today.", "Covers tired, unwell and hard going."),
      c("f-shaanai", "しゃあないな。", "しゃあないな", "仕方ないね。", "It can't be helped. / Oh well."),
      c("f-shoumonai", "しょうもな！", "しょうもな", "くだらない！", "That's so dumb!", "Often said while laughing, at a bad joke."),
      c("f-yayakoshii", "この手続き、ややこしいな。", "このてつづきややこしいな", "この手続き、複雑だね。", "This paperwork is a pain."),
      c("f-haratatsu", "ほんま腹立つわ。", "ほんまはらたつわ", "本当に腹が立つよ。", "It really makes me angry."),
      c("f-bikkuri", "めっちゃびっくりしたわ。", "めっちゃびっくりしたわ", "すごくびっくりしたよ。", "That scared me half to death."),
      c("f-ureshii", "ほんま助かったわ、ありがとう。", "ほんまたすかったわありがとう", "本当に助かったよ、ありがとう。", "You really saved me, thanks."),
      c("f-kanawan", "毎日雨で、かなわんなあ。", "まいにちあめでかなわんなあ", "毎日雨で、うんざりだねえ。", "Rain every day, I'm fed up with it."),
      h("f-uttoi", "うっといなあ。", "うっといなあ", "うっとうしいなあ。", "So annoying."),
      h("f-irachi", "うちの父、いらちやねん。", "うちのちちいらちやねん", "うちの父、せっかちなんだ。", "My dad's always in a rush.", "いらち: someone impatient, a joke Osakans make about themselves."),
      h("f-ikezu", "いけずやなあ。", "いけずやなあ", "意地悪だなあ。", "You're so mean.", "Especially Kyoto; can be teasing."),
    ],
  },
  {
    id: "people", title: "People", jp: "うち・自分・おかん",
    intro: "How people refer to themselves, to you and to their family.",
    points: [
      {
        title: "I and you",
        body: "うち is a casual 'I', mostly used by women and girls. Men mostly say 俺 or 僕. The surprise is 自分: in Kansai it often means 'you'. Using it back can sound pushy, so call people by name instead.",
        rows: [["私", "うち"], ["君 / あなた", "自分"], ["お母さん (one's own)", "おかん"], ["お父さん (one's own)", "おとん"], ["おじさん", "おっちゃん"], ["おばさん", "おばちゃん"]],
      },
      { title: "さん and ちゃん on food", body: "A few foods get a さん or ちゃん: 飴ちゃん, お豆さん, お芋さん. Older women really do carry 飴ちゃん and hand them out." },
    ],
    cards: [
      c("p-uchi", "うち、行かへんわ。", "うちいかへんわ", "私は行かないよ。", "I'm not going.", "Mostly women. Say 俺 or 僕 if that's what you use."),
      c("p-okan", "おかんに電話せな。", "おかんにでんわせな", "母に電話しないと。", "I have to call my mum.", "せな is せなあかん cut short. Only for your own mother."),
      c("p-occhan", "あのおっちゃん、おもろいな。", "あのおっちゃんおもろいな", "あのおじさん、おもしろいね。", "That guy's funny."),
      c("p-obachan", "おばちゃんに飴ちゃんもろた。", "おばちゃんにあめちゃんもろた", "おばさんに飴をもらった。", "An old lady gave me a sweet."),
      c("p-minna", "みんな、もう来てるで。", "みんなもうきてるで", "みんな、もう来てるよ。", "Everyone's already here."),
      c("p-tomodachi", "大学の友達やねん。", "だいがくのともだちやねん", "大学の友達なんだ。", "He's a friend from uni."),
      h("p-jibun", "自分、どこ出身？", "じぶんどこしゅっしん", "君、どこ出身？", "Where are you from?", "自分 = you. Not a question about themselves."),
      h("p-ametyan", "飴ちゃん、いる？", "あめちゃんいる", "飴、いる？", "Want a sweet?"),
      h("p-niichan", "兄ちゃん、これ安いで！", "にいちゃんこれやすいで", "お兄さん、これ安いよ！", "Hey mate, this is a bargain!", "Market sellers; 姉ちゃん to women."),
      h("p-tsure", "昨日、ツレと飲んでてん。", "きのうつれとのんでてん", "昨日、友達と飲んでいたんだ。", "I was out drinking with a mate.", "ツレ: a close friend, mostly said by men."),
      h("p-wai", "ワイ、もう帰るで。", "わいもうかえるで", "俺、もう帰るよ。", "I'm off home.", "Old men, manga and internet slang."),
    ],
  },
  {
    id: "campus", title: "College life", jp: "大学生活",
    intro: "What you'll hear on campus. In Kansai you don't say 一年生 at university: years are counted with 回生.",
    points: [
      {
        title: "Campus words",
        body: "回生 counts your year at university, and is a clear Kansai marker. 下宿 is used for living alone near campus, not only for a boarding house. やって at the end of a sentence passes on what you heard.",
        rows: [["一年生 (university)", "一回生"], ["一人暮らしをする", "下宿する / 一人暮らしする"], ["明日までだって", "明日までやって"], ["休みなんだって", "休みなんやって"]],
      },
    ],
    cards: [
      c("cam-nankaisei", "今、何回生？", "いまなんかいせい", "今、何年生？", "What year are you in?"),
      c("cam-ikkaisei", "一回生やねん。", "いっかいせいやねん", "一年生なんだ。", "I'm a first-year."),
      c("cam-tani", "単位、落としてもうた。", "たんいおとしてもうた", "単位を落としてしまった。", "I failed a class."),
      c("cam-report", "レポート、明日までやって。", "れぽーとあしたまでやって", "レポート、明日までだって。", "I heard the report's due tomorrow."),
      c("cam-note", "ノート見せてくれへん？", "のーとみせてくれへん", "ノート見せてくれない？", "Could you show me your notes?"),
      c("cam-nangen", "今日、何限まであるん？", "きょうなんげんまであるん", "今日、何限まであるの？", "What period do you have class until today?"),
      c("cam-circle", "サークル、なんか入ってるん？", "さーくるなんかはいってるん", "サークル、何か入ってるの？", "Are you in any clubs?"),
      c("cam-baito", "バイト、何してるん？", "ばいとなにしてるん", "バイト、何してるの？", "What's your part-time job?"),
      c("cam-ichigen", "明日一限やから、もう寝るわ。", "あしたいちげんやからもうねるわ", "明日一限だから、もう寝るよ。", "I've got first period tomorrow, so I'm going to bed."),
      c("cam-geshuku", "大学の近くで下宿してんねん。", "だいがくのちかくでげしゅくしてんねん", "大学の近くで一人暮らししているんだ。", "I live on my own near campus."),
      c("cam-test", "テスト、全然わからへんかったわ。", "てすとぜんぜんわからへんかったわ", "テスト、全然わからなかったよ。", "I had no clue on that test."),
      c("cam-kansaiben", "関西弁、まだ勉強中やねん。", "かんさいべんまだべんきょうちゅうやねん", "関西弁は、まだ勉強中なんだ。", "I'm still learning Kansai-ben."),
    ],
  },
  {
    id: "town", title: "Food and getting around", jp: "食べ物と街",
    intro: "Ordering, meeting up and moving around the city.",
    points: [
      {
        title: "Local names",
        body: "McDonald's is マクド and Universal Studios is ユニバ. A pork bun is 豚まん, because 肉 on its own tends to mean beef here. キタ is the Umeda side and ミナミ the Namba side.",
        rows: [["マック", "マクド"], ["肉まん", "豚まん"], ["たこ焼きパーティー", "たこパ"], ["ごちそうさま", "ごちそうさん"]],
      },
      { title: "Inviting people", body: "A negative question invites, as in standard Japanese: 行かへん？ is 'want to go?'. Adding や to the volitional pushes a little: 行こうや." },
    ],
    cards: [
      c("t-makudo", "マクド行かへん？", "まくどいかへん", "マック行かない？", "Want to go to McDonald's?"),
      c("t-takopa", "週末、たこパしよや。", "しゅうまつたこぱしよや", "週末、たこ焼きパーティーしようよ。", "Let's have a takoyaki party this weekend."),
      c("t-butaman", "豚まん、買うて帰ろ。", "ぶたまんこうてかえろ", "肉まん、買って帰ろう。", "Let's get pork buns on the way home."),
      c("t-minami", "ミナミで晩ご飯食べへん？", "みなみでばんごはんたべへん", "難波のほうで晩ご飯食べない？", "Want to get dinner in Minami?"),
      c("t-norikae", "どこで乗り換えたらええん？", "どこでのりかえたらええん", "どこで乗り換えればいいの？", "Where should I change trains?"),
      c("t-kanjousen", "環状線、止まってるんやって。", "かんじょうせんとまってるんやって", "環状線、止まってるんだって。", "Apparently the Loop Line's stopped."),
      c("t-konamon", "粉もん、好きやねん。", "こなもんすきやねん", "粉物が好きなんだ。", "I love flour-based food.", "Okonomiyaki, takoyaki and friends."),
      c("t-hitotsu", "これ、ひとつちょうだい。", "これひとつちょうだい", "これ、ひとつください。", "One of these, please.", "Normal at a market stall. Elsewhere, ください."),
      c("t-ippai", "もうお腹いっぱいやわ。", "もうおなかいっぱいやわ", "もうお腹いっぱいだよ。", "I'm stuffed."),
      c("t-gochisousan", "ごちそうさん！", "ごちそうさん", "ごちそうさま！", "Thanks, that was great! (leaving a casual place)"),
      h("t-nidozuke", "二度漬けはあかんで。", "にどづけはあかんで", "二度漬けはだめだよ。", "No double-dipping!", "The rule of the shared sauce pot at kushikatsu shops."),
      h("t-ookini", "おおきに！", "おおきに", "ありがとう！", "Thank you!", "From shops and older people. Coming from you it may sound like an act; ありがとう is normal."),
      h("t-maido", "まいど！", "まいど", "いつもありがとうございます！", "Hello, thanks for coming!", "Shopkeepers to customers."),
    ],
  },
  {
    id: "banter", title: "Banter", jp: "ボケとツッコミ",
    intro: "Joking is part of ordinary conversation here. Someone says something silly (ボケ), someone calls it out (ツッコミ), and leaving a joke hanging is the only real mistake.",
    points: [
      { title: "How it works", body: "When a friend says something absurd, a quick なんでやねん or なんやそれ is friendly, not rude. A story is expected to end in a punchline, the オチ, so you may be asked for one." },
      { title: "アホ and バカ", body: "In Osaka アホ is usually light and often affectionate, while バカ stings. In Tokyo it tends to be the other way round. Say either only to people you know well." },
      { title: "知らんけど", body: "Added after a confident claim, it means 'but don't quote me on that'. It's a joke at your own expense, so it doesn't suit serious topics." },
    ],
    cards: [
      c("b-nandeyanen", "なんでやねん！", "なんでやねん", "なんでだよ！", "What?! / No way! / As if!", "The classic comeback to something silly. It isn't really asking why."),
      c("b-shirankedo", "あそこ、めっちゃおいしいで。知らんけど。", "あそこめっちゃおいしいでしらんけど", "あそこ、すごくおいしいよ。よく知らないけど。", "That place is amazing. Not that I'd know."),
      c("b-nanyasore", "なんやそれ！", "なんやそれ", "なんだよそれ！", "What on earth is that?!"),
      c("b-usoyan", "うそやん！", "うそやん", "うそでしょ！", "You're kidding!"),
      c("b-ahoyana", "アホやなあ。", "あほやなあ", "ばかだなあ。", "You're such an idiot. (fond)", "Friends only."),
      c("b-ochi", "ほんで、オチは？", "ほんでおちは", "それで、オチは？", "And the punchline is …?"),
      c("b-mouee", "もうええわ！", "もうええわ", "もういいよ！", "OK, enough already!", "Also how comedy duos end their act."),
      c("b-honmanan", "それ、ほんまなん？", "それほんまなん", "それ、本当なの？", "Is that actually true?"),
      h("b-iketara", "行けたら行くわ。", "いけたらいくわ", "行けたら行くよ。", "I'll come if I can.", "Take it as a probable no."),
      h("b-kangaetoku", "考えとくわ。", "かんがえとくわ", "考えておくよ。", "I'll think about it.", "Usually a soft no as well."),
      h("b-donaiyanen", "どないやねん！", "どないやねん", "どうなってるんだよ！", "What's that supposed to be?!"),
      h("b-shibaku", "しばくぞ！", "しばくぞ", "殴るぞ！", "I'll smack you!", "A joke between close friends, a threat from a stranger. Don't use it."),
      h("b-moukari", "儲かりまっか？ ぼちぼちでんな。", "もうかりまっかぼちぼちでんな", "儲かっていますか？ まあまあですね。", "How's business? — Can't complain.", "The famous merchant greeting. Nobody your age says it seriously."),
    ],
  },
  {
    id: "nearby", title: "Kyoto, Kobe and further", jp: "京都・神戸",
    intro: "Kansai-ben isn't one dialect. You'll meet these from classmates who commute in. They're for understanding only.",
    points: [
      {
        title: "Same meaning, different place",
        body: "The negative of 来る is the best giveaway of where someone's from. Younger speakers mix these, so treat them as tendencies, not rules.",
        rows: [["来ない (Osaka)", "けえへん"], ["来ない (Kyoto)", "きいひん"], ["来ない (Kobe, and many young people)", "こうへん"], ["している (Osaka)", "してる / しとる"], ["している (Kobe)", "しとう"], ["食べない (south Osaka, Nara, Wakayama)", "食べやん"]],
      },
    ],
    cards: [
      h("n-kiihin", "まだきいひんなあ。", "まだきいひんなあ", "まだ来ないねえ。", "Still not here.", "Kyoto."),
      h("n-kouhen", "バス、こうへんな。", "ばすこうへんな", "バス、来ないね。", "The bus isn't coming.", "Kobe, and younger speakers all over."),
      h("n-shitou", "今、何しとう？", "いまなにしとう", "今、何してる？", "What are you doing?", "Kobe: ている → とう."),
      h("n-shittou", "それ、知っとうで。", "それしっとうで", "それ、知ってるよ。", "I know that.", "Kobe."),
      h("n-shiihin", "そんなことしいひん。", "そんなことしいひん", "そんなことしない。", "I don't do that.", "Kyoto; Osaka says せえへん."),
      h("n-tabeyan", "もう食べやんの？", "もうたべやんの", "もう食べないの？", "Aren't you eating any more?", "South Osaka, Nara, Wakayama, and spreading among young people."),
      h("n-yoshi", "早よ食べよし。", "はよたべよし", "早く食べなさい。", "Eat up, now.", "Kyoto, a gentle order from older women."),
      h("n-oideyasu", "おいでやす。", "おいでやす", "いらっしゃいませ。", "Welcome.", "Kyoto shops and inns."),
    ],
  },
];

export const KANSAI_TALKS: KansaiTalk[] = [
  {
    id: "first-day", title: "First day of class", scene: "Before a lecture. The person next to you starts talking.", a: "Classmate", b: "You",
    lines: [
      { who: "A", k: "ここ、空いてる？", r: "ここあいてる", s: "ここ、空いてる？", e: "Is this seat free?" },
      { who: "B", k: "空いてるで。どうぞ。", r: "あいてるでどうぞ", s: "空いてるよ。どうぞ。", e: "Yeah, go ahead." },
      { who: "A", k: "ありがとう。自分、何回生？", r: "ありがとうじぶんなんかいせい", s: "ありがとう。君、何年生？", e: "Thanks. What year are you?" },
      { who: "B", k: "一回生やねん。留学生やで。", r: "いっかいせいやねんりゅうがくせいやで", s: "一年生なんだ。留学生だよ。", e: "First-year. I'm an international student." },
      { who: "A", k: "え、ほんまに？ 関西弁うまいやん！", r: "えほんまにかんさいべんうまいやん", s: "え、本当に？ 関西弁、上手じゃない！", e: "Really? Your Kansai-ben's great!" },
      { who: "B", k: "まだ勉強中やねん。間違ってたら教えてな。", r: "まだべんきょうちゅうやねんまちがってたらおしえてな", s: "まだ勉強中なんだ。間違っていたら教えてね。", e: "I'm still learning. Tell me if I get something wrong." },
      { who: "A", k: "ええよ、任しとき！", r: "ええよまかしとき", s: "いいよ、任せて！", e: "Sure, leave it to me!" },
    ],
  },
  {
    id: "lunch", title: "What's for lunch?", scene: "Second period has just finished.", a: "Friend", b: "You",
    lines: [
      { who: "A", k: "お腹すいたなあ。学食行かへん？", r: "おなかすいたなあがくしょくいかへん", s: "お腹すいたねえ。学食行かない？", e: "I'm hungry. Want to go to the cafeteria?" },
      { who: "B", k: "ええな。けど、今めっちゃ混んでるんちゃう？", r: "ええなけどいまめっちゃこんでるんちゃう", s: "いいね。でも、今すごく混んでるんじゃない？", e: "Sounds good. But isn't it packed right now?" },
      { who: "A", k: "せやなあ。ほな、外で食べよか。", r: "せやなあほなそとでたべよか", s: "そうだねえ。じゃあ、外で食べようか。", e: "True. Let's eat out, then." },
      { who: "B", k: "駅前のうどん屋、安いし、うまいで。", r: "えきまえのうどんややすいしうまいで", s: "駅前のうどん屋、安いし、おいしいよ。", e: "The udon place by the station is cheap and good." },
      { who: "A", k: "ほんま？ なんぼぐらい？", r: "ほんまなんぼぐらい", s: "本当？ いくらぐらい？", e: "Really? About how much?" },
      { who: "B", k: "五百円ぐらいやで。知らんけど。", r: "ごひゃくえんぐらいやでしらんけど", s: "五百円ぐらいだよ。よく知らないけど。", e: "About 500 yen. Don't quote me on that." },
      { who: "A", k: "知らんのかい！", r: "しらんのかい", s: "知らないのかよ！", e: "So you don't know!" },
    ],
  },
  {
    id: "late", title: "Running late", scene: "You were meant to meet at ten. It's quarter past, and your phone rings.", a: "Friend", b: "You",
    lines: [
      { who: "A", k: "もしもし？ 今どこにおるん？", r: "もしもしいまどこにおるん", s: "もしもし？ 今どこにいるの？", e: "Hello? Where are you?" },
      { who: "B", k: "ごめん！ 寝坊してもうてん。", r: "ごめんねぼうしてもうてん", s: "ごめん！ 寝坊してしまったんだ。", e: "Sorry! I overslept." },
      { who: "A", k: "またかいな。あとどれぐらいかかるん？", r: "またかいなあとどれぐらいかかるん", s: "またなの。あとどれぐらいかかるの？", e: "Again? How much longer will you be?" },
      { who: "B", k: "今、電車乗ったとこやから、二十分ぐらいやな。", r: "いまでんしゃのったとこやからにじゅっぷんぐらいやな", s: "今、電車に乗ったところだから、二十分ぐらいだね。", e: "I've just got on the train, so about twenty minutes." },
      { who: "A", k: "しゃあないなあ。カフェで待っとくわ。", r: "しゃあないなあかふぇでまっとくわ", s: "仕方ないなあ。カフェで待っておくよ。", e: "Oh well. I'll wait in the café." },
      { who: "B", k: "ほんまごめんな。コーヒーおごるわ。", r: "ほんまごめんなこーひーおごるわ", s: "本当にごめんね。コーヒーおごるよ。", e: "I'm really sorry. The coffee's on me." },
      { who: "A", k: "ケーキもやで！", r: "けーきもやで", s: "ケーキもだよ！", e: "And cake!" },
    ],
  },
  {
    id: "takopa", title: "Planning a takoyaki party", scene: "Friday, after class.", a: "Friend", b: "You",
    lines: [
      { who: "A", k: "明日、うちでたこパするんやけど、けえへん？", r: "あしたうちでたこぱするんやけどけえへん", s: "明日、うちでたこ焼きパーティーするんだけど、来ない？", e: "I'm having a takoyaki party at mine tomorrow. Want to come?" },
      { who: "B", k: "行く行く！ なんか持っていこか？", r: "いくいくなんかもっていこか", s: "行く行く！ 何か持っていこうか？", e: "Yes! Shall I bring something?" },
      { who: "A", k: "ほな、飲み物買うてきてくれへん？", r: "ほなのみものこうてきてくれへん", s: "じゃあ、飲み物買ってきてくれない？", e: "Then could you bring some drinks?" },
      { who: "B", k: "ええよ。何時に行ったらええ？", r: "ええよなんじにいったらええ", s: "いいよ。何時に行けばいい？", e: "Sure. What time should I come?" },
      { who: "A", k: "六時ぐらいでええで。たこ焼き、焼いたことある？", r: "ろくじぐらいでええでたこやきやいたことある", s: "六時ぐらいでいいよ。たこ焼き、焼いたことある？", e: "Around six is fine. Have you ever made takoyaki?" },
      { who: "B", k: "ないねん。難しいんちゃう？", r: "ないねんむずかしいんちゃう", s: "ないんだ。難しいんじゃない？", e: "No. Isn't it hard?" },
      { who: "A", k: "そんなことないで。うちが教えたるわ。", r: "そんなことないでうちがおしえたるわ", s: "そんなことないよ。私が教えてあげる。", e: "Not at all. I'll show you." },
    ],
  },
  {
    id: "professor", title: "Looking for a professor", scene: "At the department office. You're polite, and the staff member is friendly.", a: "Office staff", b: "You",
    lines: [
      { who: "B", k: "すみません、山田先生、いてはりますか？", r: "すみませんやまだせんせいいてはりますか", s: "すみません、山田先生はいらっしゃいますか？", e: "Excuse me, is Professor Yamada in?" },
      { who: "A", k: "山田先生やったら、さっき授業に行きはりましたよ。", r: "やまだせんせいやったらさっきじゅぎょうにいきはりましたよ", s: "山田先生なら、さっき授業に行かれましたよ。", e: "Professor Yamada just left for class." },
      { who: "B", k: "そうですか。何時ごろ戻りはりますか？", r: "そうですかなんじごろもどりはりますか", s: "そうですか。何時ごろ戻られますか？", e: "I see. When will the professor be back?" },
      { who: "A", k: "三時ぐらいちゃうかな。急いではる？", r: "さんじぐらいちゃうかないそいではる", s: "三時ぐらいじゃないかな。お急ぎですか？", e: "Around three, I think. Are you in a hurry?" },
      { who: "B", k: "いえ、大丈夫です。また来ます。", r: "いえだいじょうぶですまたきます", s: "いえ、大丈夫です。また来ます。", e: "No, that's fine. I'll come back." },
      { who: "A", k: "伝えときますね。気ぃつけて。", r: "つたえときますねきいつけて", s: "伝えておきますね。気をつけて。", e: "I'll pass that on. Take care." },
    ],
  },
  {
    id: "lost-wallet", title: "Where's my wallet?", scene: "Leaving a restaurant with a friend.", a: "Friend", b: "You",
    lines: [
      { who: "B", k: "あかん、財布あらへん！", r: "あかんさいふあらへん", s: "だめだ、財布がない！", e: "Oh no, my wallet's gone!" },
      { who: "A", k: "うそやん。カバンの中、ちゃんと見たん？", r: "うそやんかばんのなかちゃんとみたん", s: "うそでしょ。カバンの中、ちゃんと見たの？", e: "You're kidding. Did you check your bag properly?" },
      { who: "B", k: "見たけど、入ってへんねん。", r: "みたけどはいってへんねん", s: "見たけど、入ってないんだ。", e: "I did, but it's not in there." },
      { who: "A", k: "店に忘れてきたんちゃう？ 戻ってみよか。", r: "みせにわすれてきたんちゃうもどってみよか", s: "店に忘れてきたんじゃない？ 戻ってみようか。", e: "Maybe you left it in the restaurant? Let's go back." },
      { who: "B", k: "あ、ちょっと待って。ポケットに入っとったわ。", r: "あちょっとまってぽけっとにはいっとったわ", s: "あ、ちょっと待って。ポケットに入ってたよ。", e: "Oh, wait. It was in my pocket." },
      { who: "A", k: "なんでやねん！ びっくりさせんといてや。", r: "なんでやねんびっくりさせんといてや", s: "なんだよ！ びっくりさせないでよ。", e: "Seriously?! Don't scare me like that." },
    ],
  },
  {
    id: "shindoi", title: "Not feeling well", scene: "A friend notices you're quiet.", a: "Friend", b: "You",
    lines: [
      { who: "A", k: "どうしたん？ 元気ないやん。", r: "どうしたんげんきないやん", s: "どうしたの？ 元気ないじゃない。", e: "What's up? You seem down." },
      { who: "B", k: "昨日から、ちょっとしんどいねん。", r: "きのうからちょっとしんどいねん", s: "昨日から、ちょっと体調が悪いんだ。", e: "I've been feeling a bit ill since yesterday." },
      { who: "A", k: "ほんま？ 熱あるんちゃう？", r: "ほんまねつあるんちゃう", s: "本当？ 熱があるんじゃない？", e: "Really? Maybe you have a fever?" },
      { who: "B", k: "わからへん。測ってへんし。", r: "わからへんはかってへんし", s: "わからない。測ってないし。", e: "I don't know. I haven't checked." },
      { who: "A", k: "今日はもう帰りや。無理したらあかんで。", r: "きょうはもうかえりやむりしたらあかんで", s: "今日はもう帰りなさい。無理しちゃだめだよ。", e: "Go home for today. Don't push yourself." },
      { who: "B", k: "せやな。ほな、先に帰るわ。", r: "せやなほなさきにかえるわ", s: "そうだね。じゃあ、先に帰るよ。", e: "Yeah. I'll head home, then." },
      { who: "A", k: "ノート取っとくから、ゆっくり休みや。", r: "のーととっとくからゆっくりやすみや", s: "ノート取っておくから、ゆっくり休んでね。", e: "I'll take notes for you, so get some rest." },
    ],
  },
  {
    id: "part-time", title: "Finding a part-time job", scene: "Chatting on the way to the station.", a: "Friend", b: "You",
    lines: [
      { who: "B", k: "バイト探してんねんけど、なんかええとこない？", r: "ばいとさがしてんねんけどなんかええとこない", s: "バイト探してるんだけど、どこかいいところない？", e: "I'm looking for a part-time job. Know anywhere good?" },
      { who: "A", k: "うちの店、人足りてへんで。居酒屋やけど。", r: "うちのみせひとたりてへんでいざかややけど", s: "うちの店、人が足りてないよ。居酒屋だけど。", e: "My place is short-staffed. It's an izakaya, though." },
      { who: "B", k: "ほんま？ 日本語、まだそんなうまないけど、いけるかな。", r: "ほんまにほんごまだそんなうまないけどいけるかな", s: "本当？ 日本語、まだそんなにうまくないけど、大丈夫かな。", e: "Really? My Japanese isn't that good yet. Would that be OK?" },
      { who: "A", k: "いけるいける。店長、めっちゃええ人やし。", r: "いけるいけるてんちょうめっちゃええひとやし", s: "大丈夫大丈夫。店長、すごくいい人だし。", e: "You'll be fine. The manager's really nice." },
      { who: "B", k: "ほな、聞いてみてくれへん？", r: "ほなきいてみてくれへん", s: "じゃあ、聞いてみてくれない？", e: "Could you ask, then?" },
      { who: "A", k: "ええで。明日言うとくわ。", r: "ええであしたいうとくわ", s: "いいよ。明日言っておくよ。", e: "Sure. I'll mention it tomorrow." },
    ],
  },
];

// ---- Guide ----

/** H = high beat, L = low, F = falls within the beat. The last one is a following が. */
export interface MelodyClass { words: [text: string, reading: string, en: string][]; osaka: string; tokyo: string; note: string }
export const KANSAI_MELODY: MelodyClass[] = [
  { words: [["風", "かぜ", "wind"], ["飴", "あめ", "sweet"], ["牛", "うし", "cow"], ["梅", "うめ", "plum"]], osaka: "HHH", tokyo: "LHH", note: "High from the very first beat. Tokyo always starts these low." },
  { words: [["石", "いし", "stone"], ["音", "おと", "sound"], ["川", "かわ", "river"], ["犬", "いぬ", "dog"], ["足", "あし", "foot"], ["色", "いろ", "colour"]], osaka: "HLL", tokyo: "LHL", note: "The reverse of Tokyo: high, then low." },
  { words: [["海", "うみ", "sea"], ["息", "いき", "breath"], ["糸", "いと", "thread"], ["肩", "かた", "shoulder"]], osaka: "LLH", tokyo: "HLL", note: "Starts low and only rises at the end; with が, the が is high." },
  { words: [["雨", "あめ", "rain"], ["秋", "あき", "autumn"], ["声", "こえ", "voice"], ["猿", "さる", "monkey"]], osaka: "LHL", tokyo: "HLL", note: "Low, then high; on its own the last beat falls (あめぇ). Younger speakers often merge this group with the one above." },
];

export const KANSAI_GUIDE: { title: string; body: string }[] = [
  {
    title: "Melody matters more than words",
    body: "People recognise Kansai-ben by its melody first. Tokyo words always change pitch between the first and second beat. Kansai words can start high and stay high, or start low and stay low. If you use やねん with Tokyo melody it sounds like an impression, so listen to real people a lot and copy whole phrases, not single words.",
  },
  {
    title: "Which one to use, and when",
    body: "With friends, in clubs and at casual jobs, use as much Kansai-ben as you like. With professors, in interviews, at the city office and in writing, use standard polite Japanese. You can still say です and ます with the local melody, as most people around you will. The JLPT tests standard Japanese only.",
  },
  {
    title: "Nobody expects it from you",
    body: "Most people will be pleased that you're trying. Start with what you hear every day (めっちゃ, ほんま, せやな, 〜やん, 〜へん) and add the rest as it starts to feel natural. Leave the rough and old-fashioned phrases alone; here they're marked 'understand only'.",
  },
  {
    title: "Stretched words",
    body: "Words of one beat are held for two: 目ぇ, 手ぇ, 木ぃ, 血ぃ, 毛ぇ. The particle after them is usually dropped: 目ぇ痛い, 手ぇ洗いや.",
  },
  {
    title: "Learning both without mixing them up",
    body: "Every phrase here shows its standard version. Think of it as a second way of speaking, not a replacement: when you write, take a test or meet someone new, go back to the standard form.",
  },
];

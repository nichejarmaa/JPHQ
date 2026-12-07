// Conversation questions: things people really ask you, to answer about yourself. Your answer is
// saved once and becomes a review card (the question is the prompt, your answer the back).
//
// Sources: questions with a `tatoeba` id are human-written Tatoeba sentences (CC BY 2.0 FR) with a
// native recording; the rest, and every answer pattern (`frames`), were written by Claude (AI) and
// are labelled as such in the app. Levels are a rough guide, not an official JLPT list.

export interface ConvoQuestion {
  id: string;            // stable: it is the review item's ref
  jp: string;
  en: string;
  level: 5 | 4 | 3 | 2;  // rough JLPT level of the question
  topic: ConvoTopic;
  tatoeba?: number;      // Tatoeba sentence id (source + native audio); absent = written by AI
  frames: string[];      // answer patterns to start from; 〇〇 = fill in (AI-written)
}

export const CONVO_TOPICS = ["About you", "Food & drink", "Likes", "Plans & free time", "Past & experience", "Opinions"] as const;
export type ConvoTopic = (typeof CONVO_TOPICS)[number];

// 〇〇 marks the part you fill in.
export const BLANK = "〇〇";

export const CONVO_QUESTIONS: ConvoQuestion[] = [
  // ---- About you ----
  { id: "name", jp: "お名前は何ですか？", en: "What's your name?", level: 5, topic: "About you", frames: ["〇〇です。", "〇〇といいます。"] },
  { id: "from", jp: "出身はどちらですか。", en: "Where are you from?", level: 4, topic: "About you", tatoeba: 147746, frames: ["〇〇出身です。", "〇〇から来ました。"] },
  { id: "live", jp: "どこに住んでいますか？", en: "Where do you live?", level: 5, topic: "About you", frames: ["〇〇に住んでいます。"] },
  { id: "job", jp: "お仕事は何をされてるんですか？", en: "What's your job?", level: 3, topic: "About you", tatoeba: 3700805, frames: ["〇〇をしています。", "〇〇で働いています。", "学生です。"] },
  { id: "major", jp: "専攻は何ですか。", en: "What's your major?", level: 4, topic: "About you", tatoeba: 141421, frames: ["〇〇を専攻しています。", "専攻は〇〇です。"] },
  { id: "siblings", jp: "兄弟はいますか？", en: "Do you have any brothers or sisters?", level: 5, topic: "About you", frames: ["はい、〇〇がいます。", "いいえ、一人っ子です。"] },
  { id: "children", jp: "お子さんはいらっしゃいますか？", en: "Do you have children?", level: 3, topic: "About you", tatoeba: 4805143, frames: ["はい、〇〇人います。", "いいえ、いません。"] },
  { id: "neighbourhood", jp: "この近くにお住まいなんですか？", en: "Do you live in this neighborhood?", level: 3, topic: "About you", tatoeba: 2484512, frames: ["はい、すぐ近くです。", "いいえ、〇〇に住んでいます。"] },
  { id: "hobby", jp: "趣味は何ですか？", en: "What are your hobbies?", level: 5, topic: "About you", frames: ["趣味は〇〇です。", "〇〇をするのが好きです。"] },
  { id: "good-at", jp: "あなたは何が得意ですか？", en: "What are you good at?", level: 4, topic: "About you", tatoeba: 2197785, frames: ["〇〇が得意です。", "〇〇をするのが得意です。"] },
  { id: "why-japanese", jp: "どうして日本語を勉強しているんですか？", en: "Why are you studying Japanese?", level: 4, topic: "About you", frames: ["〇〇から、日本語を勉強しています。", "〇〇ために勉強しています。"] },
  { id: "since-japanese", jp: "いつから日本語を勉強していますか？", en: "Since when have you been studying Japanese?", level: 4, topic: "About you", frames: ["〇〇から勉強しています。", "〇〇前から勉強しています。"] },
  { id: "recent-hobby", jp: "最近、はまっていることはありますか？", en: "Is there anything you've been into lately?", level: 3, topic: "About you", frames: ["最近は〇〇にはまっています。", "特にないです。"] },

  // ---- Food & drink ----
  { id: "fav-food", jp: "好きな食べ物は何ですか？", en: "What's your favorite food?", level: 5, topic: "Food & drink", tatoeba: 3114646, frames: ["好きな食べ物は〇〇です。", "〇〇が一番好きです。"] },
  { id: "fav-veg", jp: "好きな野菜は何ですか？", en: "What is your favorite vegetable?", level: 5, topic: "Food & drink", tatoeba: 2759288, frames: ["〇〇が好きです。"] },
  { id: "dislike-food", jp: "嫌いな食べ物ってありますか？", en: "Is there any food you don't like?", level: 4, topic: "Food & drink", tatoeba: 175407, frames: ["〇〇があまり好きじゃないです。", "特にありません。"] },
  { id: "want-eat", jp: "何食べたい？", en: "What do you want to eat?", level: 5, topic: "Food & drink", tatoeba: 3466602, frames: ["〇〇が食べたい。", "なんでもいいよ。"] },
  { id: "breakfast", jp: "今朝は何を食べましたか？", en: "What did you eat this morning?", level: 5, topic: "Food & drink", frames: ["〇〇を食べました。", "何も食べませんでした。"] },
  { id: "lunch-where", jp: "いつもどこで昼ごはんを食べますか？", en: "Where do you usually eat lunch?", level: 5, topic: "Food & drink", tatoeba: 10953765, frames: ["いつも〇〇で食べます。"] },
  { id: "coffee", jp: "コーヒーはお好きですか？", en: "Do you like coffee?", level: 4, topic: "Food & drink", tatoeba: 2739786, frames: ["はい、毎朝飲みます。", "いいえ、あまり飲みません。", "〇〇のほうが好きです。"] },
  { id: "alcohol", jp: "お酒は飲まれますか？", en: "Do you drink alcohol?", level: 3, topic: "Food & drink", tatoeba: 2739777, frames: ["はい、〇〇をよく飲みます。", "いいえ、飲みません。"] },
  { id: "mexican", jp: "メキシコ料理って食べたことある？", en: "Have you ever eaten Mexican food?", level: 4, topic: "Food & drink", tatoeba: 3554313, frames: ["うん、あるよ。〇〇が好き。", "ううん、まだない。"] },

  // ---- Likes ----
  { id: "dogs-cats", jp: "犬と猫どっちが好き？", en: "Which do you prefer, dogs or cats?", level: 5, topic: "Likes", tatoeba: 3643242, frames: ["〇〇のほうが好き。", "どっちも好き。"] },
  { id: "fav-animal", jp: "好きな動物は何ですか？", en: "What is your favorite animal?", level: 5, topic: "Likes", tatoeba: 2759287, frames: ["〇〇が好きです。"] },
  { id: "spring-autumn", jp: "春と秋ではどっちが好き？", en: "Which do you prefer, spring or autumn?", level: 4, topic: "Likes", tatoeba: 3114624, frames: ["〇〇のほうが好き。", "どっちも好きだけど、〇〇かな。"] },
  { id: "music", jp: "音楽はお好きですか？", en: "Do you like music?", level: 4, topic: "Likes", tatoeba: 2499122, frames: ["はい、特に〇〇が好きです。"] },
  { id: "music-kind", jp: "普段どんな音楽聴いてるの？", en: "What kind of music do you usually listen to?", level: 4, topic: "Likes", tatoeba: 3179530, frames: ["〇〇をよく聴いてる。", "最近は〇〇ばかり聴いてる。"] },
  { id: "singer", jp: "好きな歌手は誰ですか？", en: "Who is your favorite singer?", level: 5, topic: "Likes", tatoeba: 173784, frames: ["〇〇が好きです。"] },
  { id: "author", jp: "好きな作家は誰ですか？", en: "Who is your favorite author?", level: 4, topic: "Likes", tatoeba: 233311, frames: ["〇〇が好きです。"] },
  { id: "movie", jp: "好きな映画は何ですか？", en: "What's your favorite movie?", level: 5, topic: "Likes", frames: ["〇〇が好きです。", "一番好きな映画は〇〇です。"] },
  { id: "travel", jp: "旅行はお好きですか？", en: "Do you like to travel?", level: 4, topic: "Likes", tatoeba: 3452042, frames: ["はい、よく〇〇に行きます。", "あまり行きません。"] },
  { id: "dance", jp: "踊れますか？", en: "Can you dance?", level: 4, topic: "Likes", tatoeba: 10939531, frames: ["はい、少し踊れます。", "いいえ、全然踊れません。"] },

  // ---- Plans & free time ----
  { id: "tonight", jp: "今日の夜予定ある？", en: "Do you have plans for tonight?", level: 5, topic: "Plans & free time", tatoeba: 3452060, frames: ["うん、〇〇に行く。", "ううん、特にない。"] },
  { id: "tomorrow", jp: "明日は何か予定ある？", en: "Do you have any plans for tomorrow?", level: 5, topic: "Plans & free time", tatoeba: 1063562, frames: ["明日は〇〇。", "特にないよ。"] },
  { id: "weekend-free", jp: "今週末は暇？", en: "Are you free this weekend?", level: 5, topic: "Plans & free time", tatoeba: 3024516, frames: ["うん、暇だよ。", "ごめん、〇〇があるんだ。"] },
  { id: "days-off", jp: "休みの日は何をしていますか？", en: "What do you do on your days off?", level: 5, topic: "Plans & free time", frames: ["たいてい〇〇をしています。", "家で〇〇しています。"] },
  { id: "want-go", jp: "どっか行きたいところある？", en: "Is there anywhere you want to go?", level: 4, topic: "Plans & free time", tatoeba: 2794995, frames: ["〇〇に行きたい。", "特にないかな。"] },
  { id: "come-often", jp: "ここにはよく来られるんですか？", en: "Do you often come here?", level: 3, topic: "Plans & free time", tatoeba: 4751844, frames: ["はい、よく来ます。", "いいえ、初めてです。"] },
  { id: "future", jp: "将来、何をしたいですか？", en: "What do you want to do in the future?", level: 4, topic: "Plans & free time", frames: ["〇〇になりたいです。", "〇〇で働きたいです。"] },

  // ---- Past & experience ----
  { id: "last-weekend", jp: "週末は何をしましたか？", en: "What did you do on the weekend?", level: 5, topic: "Past & experience", frames: ["〇〇をしました。", "友達と〇〇に行きました。"] },
  { id: "bedtime", jp: "昨日何時に寝た？", en: "What time did you go to bed yesterday?", level: 5, topic: "Past & experience", tatoeba: 3395375, frames: ["〇〇時ごろ寝た。", "遅くまで起きてた。"] },
  { id: "trip-how", jp: "旅行はどうでしたか？", en: "How was your trip?", level: 5, topic: "Past & experience", tatoeba: 4270214, frames: ["とても楽しかったです。〇〇がよかったです。"] },
  { id: "christmas", jp: "去年のクリスマスは何してた？", en: "What did you do last Christmas?", level: 4, topic: "Past & experience", tatoeba: 3689545, frames: ["家族と〇〇してた。", "特に何もしてない。"] },
  { id: "summer", jp: "夏休みはどこかへ行きましたか。", en: "Did you go anywhere during the summer vacation?", level: 4, topic: "Past & experience", tatoeba: 187170, frames: ["はい、〇〇へ行きました。", "いいえ、どこへも行きませんでした。"] },
  { id: "been-japan", jp: "日本に行ったことはありますか？", en: "Have you ever been to Japan?", level: 4, topic: "Past & experience", frames: ["はい、〇〇に行ったことがあります。", "いいえ、まだ行ったことがありません。"] },
  { id: "fuji", jp: "富士山に登ったことはありますか？", en: "Have you ever climbed Mt. Fuji?", level: 4, topic: "Past & experience", tatoeba: 3332582, frames: ["はい、一度あります。", "いいえ、ありません。いつか登りたいです。"] },
  { id: "sing-public", jp: "人前で歌を歌ったことはありますか？", en: "Have you ever sung in public?", level: 4, topic: "Past & experience", tatoeba: 2298473, frames: ["はい、〇〇で歌ったことがあります。", "いいえ、一度もありません。"] },
  { id: "book", jp: "最近何か面白い本読まれましたか？", en: "Have you read any interesting books recently?", level: 3, topic: "Past & experience", tatoeba: 4055090, frames: ["はい、〇〇を読みました。", "最近はあまり読んでいません。"] },
  { id: "santa", jp: "何歳までサンタさん信じてた？", en: "How old were you when you stopped believing in Santa Claus?", level: 3, topic: "Past & experience", tatoeba: 3689578, frames: ["〇〇歳まで信じてた。", "最初から信じてなかった。"] },
  { id: "childhood", jp: "子どものころ、どんな子どもでしたか？", en: "What were you like as a child?", level: 3, topic: "Past & experience", frames: ["〇〇な子どもでした。", "よく〇〇していました。"] },
  { id: "best-place", jp: "今まで行った中で、一番よかった場所はどこですか？", en: "Of all the places you've been, which was the best?", level: 3, topic: "Past & experience", frames: ["〇〇が一番よかったです。"] },
  { id: "abroad", jp: "留学の経験はおありですか？", en: "Have you ever studied abroad?", level: 2, topic: "Past & experience", tatoeba: 3440945, frames: ["はい、〇〇に留学していました。", "いいえ、ありません。"] },

  // ---- Opinions ----
  { id: "ghosts", jp: "幽霊って信じますか？", en: "Do you believe in ghosts?", level: 4, topic: "Opinions", tatoeba: 4843465, frames: ["はい、信じます。", "いいえ、信じません。"] },
  { id: "aliens", jp: "宇宙人っていると思う？", en: "Do you think there are aliens?", level: 4, topic: "Opinions", tatoeba: 3400819, frames: ["いると思う。", "いないと思う。"] },
  { id: "hardest", jp: "日本語で一番難しいのは何だと思いますか？", en: "What do you think is the hardest thing about Japanese?", level: 3, topic: "Opinions", frames: ["〇〇が一番難しいと思います。"] },
  { id: "lottery", jp: "もし宝くじが当たったら、何をしますか？", en: "If you won the lottery, what would you do?", level: 3, topic: "Opinions", frames: ["まず〇〇を買います。", "〇〇に旅行します。"] },
  { id: "country-good", jp: "あなたの国のいいところは何ですか？", en: "What's good about your country?", level: 3, topic: "Opinions", frames: ["〇〇ところです。", "〇〇がおいしいところです。"] },
  { id: "influence", jp: "一番影響を受けた人は誰ですか？", en: "Who has influenced you the most?", level: 2, topic: "Opinions", frames: ["〇〇に一番影響を受けました。"] },
  { id: "job-choose", jp: "仕事を選ぶとき、何を一番大切にしますか？", en: "What matters most to you when choosing a job?", level: 2, topic: "Opinions", frames: ["〇〇を一番大切にします。"] },
  { id: "news", jp: "最近、気になっているニュースはありますか？", en: "Is there any news you've been following lately?", level: 2, topic: "Opinions", frames: ["〇〇のニュースが気になっています。", "あまりニュースを見ていません。"] },
  { id: "friendship", jp: "男女間の友情って成立すると思いますか？", en: "Do you think that men and women can ever just be friends?", level: 2, topic: "Opinions", tatoeba: 2740719, frames: ["成立すると思います。", "人によると思います。"] },
];

export const convoQuestion = (id: string) => CONVO_QUESTIONS.find((q) => q.id === id);

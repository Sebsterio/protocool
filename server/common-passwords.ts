// The passwords that people choose most, of at least 8 characters (Better Auth refuses shorter ones). Written by hand from
// the kinds that lead every published list, so there is no package and no request to another service.
const COMMON = new Set(
	`password password1 password12 password123 password1234 password! password1! passw0rd p@ssword p@ssw0rd passwort
	password01 password11 mypassword yourpassword newpassword nopassword thepassword
	12345678 123456789 1234567890 12345678910 0123456789 01234567 123123123 12341234 1234554321 12344321 87654321 987654321
	9876543210 0987654321 11223344 1122334455 112233445566 123454321 123321123 147258369 147852369 159357159 741852963
	789456123 123456789a 12345678a a12345678 a123456789 1234567a 123456abc abc12345 abc123456 abcd1234 abcd12345 abcdefgh
	abcdefghi abcdefg1 1234abcd 1234qwer 12345qwert 123qweasd 1q2w3e4r 1q2w3e4r5t 1qaz2wsx 1qazxsw2 qazwsxedc zaq12wsx
	q1w2e3r4 q1w2e3r4t5 qwertyui qwertyuiop qwerty12 qwerty123 qwerty1234 qwerty12345 qwer1234 asdfghjk asdfghjkl asdf1234
	zxcvbnm1 zxcvbnm123 1qaz2wsx3edc qwertzui qwertz123 azertyui azertyuiop
	iloveyou iloveyou1 iloveyou2 iloveyou123 loveyou1 lovelove welcome1 welcome123 letmein1 letmein123 changeme changeme1
	admin123 admin1234 administrator adminadmin rootroot testtest test1234 test12345 secret123 default1 computer internet
	football football1 baseball baseball1 basketball superman superman1 batman123 spiderman starwars pokemon1 pokemon123
	princess princess1 sunshine sunshine1 butterfly chocolate jennifer michelle michael1 jordan23 charlie1 daniel123
	dragon123 monkey123 shadow123 master123 trustno1 whatever freedom1 liverpool chelsea1 arsenal1 barcelona realmadrid
	mercedes corvette samsung1 samsung123 google123 facebook minecraft fortnite computer1 blink182 metallica slipknot
	protocool protocool1 workout1 workout123 fitness1 training`.split(/\s+/)
);

/** Whether a password is among the first ones to be guessed for this email address. */
export function isCommonPassword(password: string, email: string): boolean {
	const lower = password.toLowerCase();
	const address = email.toLowerCase();
	return (
		COMMON.has(lower) ||
		new Set(lower).size <= 2 || // aaaaaaaa, 12121212
		lower === address ||
		lower === address.split("@")[0]
	);
}

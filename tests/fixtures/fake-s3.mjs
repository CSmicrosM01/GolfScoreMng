// テスト用の、メモリ上の保存先。本番の S3 には触らない
import { createHash } from 'node:crypto';

export const store = new Map();
// 書き込みの直前に行うこと。ほかの人の保存が割り込む場面や、S3 の失敗を作るために使う
export const hooks = { beforePut: null };

class Command {
    constructor(input) {
        this.input = input;
    }
}
export class PutObjectCommand extends Command {}
export class GetObjectCommand extends Command {}
export class ListObjectsV2Command extends Command {}

const fail = (name, status) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });
// 中身から決まる版の印。本物の S3 と同じく、引用符が付く
const etagOf = (body) => `"${createHash('md5').update(body).digest('hex')}"`;

// 条件付きの書き込み。返す失敗は本物の S3 と同じにする
// https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html
function ensureCondition({ Key, IfMatch, IfNoneMatch }) {
    if (IfNoneMatch === '*' && store.has(Key)) throw fail('PreconditionFailed', 412);
    if (IfMatch === undefined) return;
    if (!store.has(Key)) throw fail('NoSuchKey', 404);
    if (IfMatch !== etagOf(store.get(Key))) throw fail('PreconditionFailed', 412);
}

export class S3Client {
    async send(command) {
        const { Key, Body, Prefix } = command.input;
        if (command instanceof PutObjectCommand) {
            await hooks.beforePut?.(command.input);
            ensureCondition(command.input);
            store.set(Key, Body);
            return { ETag: etagOf(Body) };
        }
        if (command instanceof GetObjectCommand) {
            if (!store.has(Key)) throw fail('NoSuchKey', 404);
            const body = store.get(Key);
            return { ETag: etagOf(body), Body: { transformToString: async () => body } };
        }
        return { Contents: [...store.keys()].filter((key) => key.startsWith(Prefix)).map((key) => ({ Key: key })) };
    }
}

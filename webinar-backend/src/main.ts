import 'reflect-metadata';
import { Body, Controller, Get, Headers, Module, Param, Post, ForbiddenException, HttpException, ConflictException, BadRequestException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AccessToken, DataPacket_Kind, RoomServiceClient, ServerError, TrackSource } from 'livekit-server-sdk';
import { Pool } from 'pg';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

function env(key: string) {
  const value = process.env[key];
  if (!value) throw new Error('Missing ' + key);
  return value;
}
const pool = new Pool({ connectionString: env('DATABASE_URL'), max: 2 });
const url = env('LIVEKIT_URL');
const key = env('LIVEKIT_API_KEY');
const secret = env('LIVEKIT_API_SECRET');
const rooms = new RoomServiceClient(url.replace(/^wss:/, 'https:'), key, secret);
const digest = (s: string) => createHash('sha256').update(s).digest();
const sources = [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO];
type Input = {email?: string; code?: string; name?: string; room?: string; target?: string; allow?: boolean; source?: number; id?: string; text?: string; revision?: number};

@Controller('webinar')
class Webinar {
  @Get('status') async status() {
    const {rows} = await pool.query('SELECT room FROM webinar_state WHERE id');
    return {room: rows[0].room};
  }
  @Post(':action') async command(@Param('action') action: string, @Headers('authorization') auth: string, @Headers('x-vercel-forwarded-for') ip: string, @Body() body: Input) {
    if (!/^Bearer [a-f0-9]{64}$/.test(auth || '')) throw new ForbiddenException();
    const identity = digest(auth).toString('hex');
    if (action === 'start' || action === 'stop') {
      const bucket = digest(ip || 'local').toString('hex');
      const attempt = await pool.query(`INSERT INTO webinar_attempt(bucket,expires) VALUES($1,now()+interval '5 minutes')
        ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN webinar_attempt.expires<=now() THEN 1 ELSE webinar_attempt.attempts+1 END,
        expires=CASE WHEN webinar_attempt.expires<=now() THEN excluded.expires ELSE webinar_attempt.expires END RETURNING attempts`,[bucket]);
      if (attempt.rows[0].attempts > 12) throw new HttpException('Try again later',429);
      const valid = typeof body.code === 'string' && timingSafeEqual(digest(body.code),digest(env('WEBINAR_START_CODE')));
      if (!valid || (action === 'start' && body.email?.toLowerCase() !== env('WEBINAR_ADMIN_EMAIL').toLowerCase())) {
        throw new ForbiddenException();
      }
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const lock = ['start','stop'].includes(action) ? 'UPDATE' : 'SHARE';
      let room = (await db.query('SELECT room FROM webinar_state WHERE id FOR ' + lock)).rows[0].room;
      if (action === 'start') {
        if (!room) {
          room = randomUUID();
          await rooms.createRoom({name:room,emptyTimeout:86400});
          await db.query('UPDATE webinar_state SET room=$1',[room]);
        }
        await db.query('INSERT INTO webinar_guest(room,identity,admin,owner) VALUES($1,$2,true,true) ON CONFLICT(room,identity) DO UPDATE SET admin=true,owner=true',[room,identity]);
      } else if (!room || room !== body.room) throw new ConflictException('Webinar has ended');
      if (action === 'join') await db.query('INSERT INTO webinar_guest(room,identity) VALUES($1,$2) ON CONFLICT DO NOTHING',[room,identity]);
      const guest = (await db.query('SELECT * FROM webinar_guest WHERE room=$1 AND identity=$2',[room,identity])).rows[0];
      let result: object = {room};
      if (['watch','watch-pulse','watch-leave'].includes(action)) {
        if (!body.id || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.id)) throw new BadRequestException();
        if (action === 'watch') {
          if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 80) throw new BadRequestException();
          await db.query('INSERT INTO webinar_viewer(room,visit,identity,name) VALUES($1,$2,$3,$4)',[room,body.id,identity,body.name.trim()]);
        } else {
          const sql = action === 'watch-leave' ? 'DELETE FROM webinar_viewer' : 'UPDATE webinar_viewer SET seen=now()';
          const change = await db.query(sql+' WHERE room=$1 AND visit=$2 AND identity=$3',[room,body.id,identity]);
          if (!change.rowCount && action === 'watch-pulse') throw new ConflictException('Viewing session ended');
        }
      } else if (action === 'join') {
        if (typeof body.name !== 'string' || !body.name.trim()) throw new BadRequestException();
        await db.query('UPDATE webinar_guest SET display_name=$3 WHERE room=$1 AND identity=$2',[room,identity,body.name.trim().slice(0,80)]);
        const token = new AccessToken(key,secret,{identity,name:body.name.trim().slice(0,80),ttl:'2m'});
        token.addGrant({room,roomJoin:true,canPublishSources:sources.filter(s=>!guest.blocked.includes(s)),canPublish:sources.some(s=>!guest.blocked.includes(s))});
        result = {room,url,token:await token.toJwt()};
      } else if (['role','chat-send','chat-edit','chat-delete','chat-pin'].includes(action)) {
        if (!guest) throw new ForbiddenException();
        if (action !== 'role') {
          if (action !== 'chat-send' && !guest.admin) throw new ForbiddenException();
          if (typeof body.id !== 'string' || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.id)) throw new BadRequestException();
          const text = typeof body.text === 'string' ? body.text.trim() : '';
          // Whitespace, control and invisible characters alone count as empty.
          if ((action === 'chat-send' || action === 'chat-edit') && (!/[^\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]/u.test(text) || text.length > 1000)) throw new BadRequestException();
          if (action === 'chat-send') {
            await db.query('INSERT INTO webinar_message(room,id,author,body) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
              [room,body.id,guest.display_name,text]);
          } else if (action === 'chat-pin') {
            if (typeof body.allow !== 'boolean') throw new BadRequestException();
            const change = await db.query('UPDATE webinar_message SET pinned=$3 WHERE room=$1 AND id=$2',[room,body.id,body.allow]);
            if (!change.rowCount) throw new ConflictException('Message has changed');
          } else {
            if (!Number.isInteger(body.revision)) throw new BadRequestException();
            const change = action === 'chat-edit'
              ? await db.query('UPDATE webinar_message SET body=$4, revision=revision+1 WHERE room=$1 AND id=$2 AND revision=$3',[room,body.id,body.revision,text])
              : await db.query('DELETE FROM webinar_message WHERE room=$1 AND id=$2 AND revision=$3',[room,body.id,body.revision]);
            if (!change.rowCount) throw new ConflictException('Message has changed');
          }
        }
        // Every pinned message, plus the latest 100 others.
        const recent = await db.query(`SELECT id,author,body,revision,pinned FROM webinar_message WHERE room=$1 AND (pinned OR id IN
          (SELECT id FROM webinar_message WHERE room=$1 AND NOT pinned ORDER BY created_at DESC,id DESC LIMIT 100)) ORDER BY created_at,id`,[room]);
        const viewers = guest.admin ? (await db.query(`SELECT visit AS id,name FROM webinar_viewer
          WHERE room=$1 AND seen > now()-interval '90 seconds' ORDER BY name,visit`,[room])).rows : undefined;
        result = {admin:!!guest.admin,messages:recent.rows,viewers};
      }
      else if (action === 'hand') {
        if (!guest) throw new ForbiddenException();
        if (typeof body.allow !== 'boolean') throw new BadRequestException();
        await rooms.updateParticipant(room, identity, {
          attributes: { raisedHand: body.allow ? String(Date.now()) : '' },
        });
      } else if (!guest?.admin) throw new ForbiddenException();
      else if (action === 'pin') {
        if (typeof body.target !== 'string') throw new BadRequestException();
        if (body.target) await rooms.getParticipant(room, body.target);
        await rooms.updateRoomMetadata(room, body.target);
      } else if (action === 'stop') {
        try { await rooms.deleteRoom(room); } catch (error) {
          if (!(error instanceof ServerError && error.code === 'not_found')) throw error;
        }
        await db.query('UPDATE webinar_state SET room=NULL');
        await db.query('DELETE FROM webinar_viewer WHERE room=$1',[room]);
        await db.query('DELETE FROM webinar_message WHERE room=$1',[room]);
        await db.query('DELETE FROM webinar_guest WHERE room=$1',[room]);
      } else if (action === 'promote' || action === 'restrict') {
        if (typeof body.allow !== 'boolean') throw new BadRequestException();
        await rooms.getParticipant(room,body.target!);
        if (action === 'promote') {
          await db.query('UPDATE webinar_guest SET admin=$3 WHERE room=$1 AND identity=$2 AND NOT owner',[room,body.target,body.allow]);
        } else {
          if (!sources.includes(body.source!)) throw new BadRequestException();
          const target = (await db.query('SELECT blocked FROM webinar_guest WHERE room=$1 AND identity=$2 FOR UPDATE',[room,body.target])).rows[0];
          const affected = body.source === TrackSource.SCREEN_SHARE ? [body.source,TrackSource.SCREEN_SHARE_AUDIO] : [body.source!];
          const blocked = sources.filter(s=>affected.includes(s) ? !body.allow : target.blocked.includes(s));
          const allowed = sources.filter(s=>!blocked.includes(s));
          await rooms.updateParticipant(room,body.target!,undefined,{canSubscribe:true,canPublishData:true,canPublish:!!allowed.length,canPublishSources:allowed});
          await db.query('UPDATE webinar_guest SET blocked=$3 WHERE room=$1 AND identity=$2',[room,body.target,blocked]);
        }
      } else if (action !== 'start') throw new BadRequestException();
      await db.query('COMMIT');
      // Tell clients to refetch now; their 10s poll covers a lost signal.
      if (action.startsWith('chat-')) await rooms.sendData(room, new Uint8Array(), DataPacket_Kind.RELIABLE, {topic:'chat'}).catch(console.error);
      return result;
    } catch (error) { await db.query('ROLLBACK'); throw error; }
    finally { db.release(); }
  }
}
@Module({controllers:[Webinar]})
class AppModule {}
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT || 3001);
}
void bootstrap();

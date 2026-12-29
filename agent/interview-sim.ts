import './src/bootstrap';
import { Agent, AgentSession, AgentSessionEventTypes, defineAgent } from '@livekit/agents';
import { CheckpointTracker } from '../lib/interview-checkpoints';
import { buildInterviewSystemPrompt, buildOpeningInstruction } from '../lib/interview-prompt';
import { createReferenceInterviewTools } from './src/reference-interview';
import { createInterviewModel } from './src/interview-model';
import { readProviderConfig } from './src/config';

export default defineAgent({
  entry: async ctx => {
    const sim = ctx.simulationContext();
    if (!sim) throw Error('Simulation required');
    const checkpoints = [
      { id: 1, phase: 'technical' as const, question: 'How did you verify your fix?', required: true, followUps: [] },
      { id: 2, phase: 'behavioral' as const, question: 'How did you collaborate with your team?', required: true, followUps: [] },
    ];
    const writes: number[] = [];
    const tracker = new CheckpointTracker(checkpoints, {}, async id => { writes.push(id); });
    const config = readProviderConfig();
    if (!config) throw Error('Missing provider configuration');
    const session = new AgentSession({ llm: createInterviewModel(config) });
    let closing = false;
    const tools = createReferenceInterviewTools({
      tracker, checkpoints, isClosing: () => closing, onSave: () => {}, onProgress: async () => {},
      onFinish: (_, context) => {
        if (closing) return;
        closing = true;
        context.speechHandle.addDoneCallback(() => {
          void session.say('Thank you for your time. That concludes the interview.').waitForPlayout().then(() => ctx.shutdown('completed'));
        });
      },
    });
    session.on(AgentSessionEventTypes.ConversationItemAdded, ({item}) => {
      if (item.type !== 'message' || !item.textContent) return;
      if (item.role === 'user') tracker.candidateSpoke(item.textContent);
      if (item.role === 'assistant') tracker.interviewerSpoke();
    });
    const instructions = buildInterviewSystemPrompt({level:'early_career', flow:'reference', candidateName:'Sam', maxSeconds:600, wrapupSeconds:540, cueToken:'simulation', plan:{version:1,level:'early_career',checkpoints}});
    await ctx.connect();
    await session.start({room:ctx.room, agent:new Agent({instructions, tools:[...tools]})});
    session.generateReply({instructions:buildOpeningInstruction('Sam',600,checkpoints[0].question)});
  },
});

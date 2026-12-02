/**
 * Turns a typed question into a filter. The offline parser runs first; when
 * it is not confident and the user is signed in (and has agreed), the
 * question goes to the assistant, which only returns a structured filter.
 * Any AI failure falls back to the offline result, so there is always an answer.
 */
import { useCallback, useRef, useState } from 'react';

import { detectQuestionLanguage, isEmptyFilter, MAX_QUESTION_LENGTH, parseLocalQuery, sanitizeFilter, type QueryContext, type QueryFilter } from '@/domain/nl-query';
import { useAuth } from '@/features/auth/auth-context';

import { useAiGate } from './ai-gate';
import { AssistantError, invokeAssistant } from './assistant-client';
import type { AssistantContext } from './assistant-context';

export interface AskState {
  question: string;
  filter: QueryFilter | null;
  /** Who produced the filter. */
  source: 'device' | 'ai' | null;
  thinking: boolean;
  /** A short note under the answer, e.g. why the AI was not used. */
  notice: string | null;
  /** Show a "Sign in for smarter answers" action. */
  offerSignIn: boolean;
}

const IDLE: AskState = { question: '', filter: null, source: null, thinking: false, notice: null, offerSignIn: false };

export function useAsk(context: (QueryContext & { assistant: AssistantContext }) | null) {
  const { user } = useAuth();
  const { ensure, element: gateElement } = useAiGate();
  const [state, setState] = useState<AskState>(IDLE);
  const request = useRef(0);

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim().slice(0, MAX_QUESTION_LENGTH);
      if (!question || !context) return;
      const mine = ++request.current;
      const local = parseLocalQuery(question, context);
      const localFilter = isEmptyFilter(local.filter) ? null : local.filter;
      const fallback = (notice: string | null, offerSignIn = false) =>
        setState({
          question,
          filter: localFilter,
          source: localFilter ? 'device' : null,
          thinking: false,
          notice: localFilter ? notice : `${notice ? `${notice} ` : ''}Try something like “food last month” or “biggest expenses this year”.`,
          offerSignIn,
        });

      if (local.confident) {
        setState({ question, filter: local.filter, source: 'device', thinking: false, notice: null, offerSignIn: false });
        return;
      }
      if (!user) {
        fallback(localFilter ? 'Showing the closest match.' : 'Finora couldn’t understand that offline.', true);
        return;
      }
      if (!(await ensure('query'))) {
        if (mine === request.current) fallback(localFilter ? 'Showing the closest match without AI.' : null);
        return;
      }

      setState({ ...IDLE, question, thinking: true });
      try {
        const answer = (await invokeAssistant({
          mode: 'query',
          context: context.assistant,
          question,
          language: detectQuestionLanguage(question),
        })) as { filter?: unknown } | null;
        if (mine !== request.current) return;
        const filter = sanitizeFilter(answer?.filter, context);
        if (!filter || isEmptyFilter(filter)) {
          fallback(localFilter ? 'The AI couldn’t narrow that down, so this is the closest match.' : 'The AI couldn’t turn that into a search.');
          return;
        }
        setState({ question, filter, source: 'ai', thinking: false, notice: null, offerSignIn: false });
      } catch (e) {
        if (mine !== request.current) return;
        const reason = e instanceof AssistantError ? e.reason : 'unavailable';
        const notice =
          reason === 'offline'
            ? 'You’re offline, so this is the closest match.'
            : reason === 'signed-out'
              ? 'Sign in again to use AI answers.'
              : 'AI answers are unavailable right now, so this is the closest match.';
        fallback(notice, reason === 'signed-out');
      }
    },
    [context, ensure, user],
  );

  const clear = useCallback(() => {
    request.current++;
    setState(IDLE);
  }, []);

  return { state, ask, clear, gateElement };
}

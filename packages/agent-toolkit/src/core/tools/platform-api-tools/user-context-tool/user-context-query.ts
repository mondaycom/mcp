import { gql } from 'graphql-request';
import { GraphqlMondayObject } from '../../../../monday-graphql/generated/graphql/graphql';

// Kept out of `*.graphql.ts` codegen until `Query.intelligence` is in the fetched schema snapshots: the field ships
// from API version 2027-04. Move it into `user-context.graphql.ts` and use the generated
// type once the schema is refetched.
export const getUserContextQuery = gql`
  query getUserContext {
    me {
      id
      name
      title
      account {
        tier
        active_members_count
        is_during_trial
        products {
          kind
          tier
        }
      }
    }
    favorites {
      object {
        id
        type
      }
    }
    intelligence {
      relevant_boards(limit: 10) {
        id
        board {
          name
        }
      }
      relevant_docs(limit: 10) {
        id
        object_id
        document {
          name
        }
      }
      relevant_people(limit: 10) {
        id
        user {
          name
        }
      }
    }
  }
`;

export const USER_CONTEXT_API_VERSION = '2027-04';

export interface GetUserContextQuery {
  me?: {
    id: string;
    name: string;
    title: string;
    account: {
      tier?: string | null;
      active_members_count?: number | null;
      is_during_trial?: boolean | null;
      products?: Array<{ kind?: string | null; tier?: string | null } | null> | null;
    };
  } | null;
  favorites?: Array<{ object?: { id?: string | null; type?: GraphqlMondayObject | null } | null }> | null;
  intelligence?: {
    relevant_boards?: Array<{ id?: string | null; board?: { name: string } | null }> | null;
    relevant_docs?: Array<{ id?: string | null; object_id?: string | null; document?: { name: string } | null }> | null;
    relevant_people?: Array<{ id?: string | null; user?: { name: string } | null }> | null;
  } | null;
}

// Configuração da nuvem (Firestore via REST, plano gratuito).
// Não precisa de apiKey: quem protege os dados são as regras do Firestore
// (firestore.rules) e a criptografia do progresso com a chave do link.
// Deixe projectId vazio para usar só o armazenamento do celular.
export const FIREBASE = {
  projectId: 'meu-treino-rosa',
  apiKey: '',
};

export const COLLECTION = 'progresso';

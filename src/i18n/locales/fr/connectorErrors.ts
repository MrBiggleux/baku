/**
 * Coded errors of the connectors of the Bestiaire kit (`bestiaire_connectors::ErrorCode`,
 * camelCase), spread into `errors` (issue #49). `network`, `timeout` and `cancelled` are
 * Baku's own texts. Every code is checked by i18n.test.ts (`CONNECTOR_ERROR_CODES`).
 */
export const connectorErrors = {
  unknownConnector: 'Intégration inconnue : {subject}.',
  disabled: 'Intégration désactivée : {subject}.',
  unknownAction:
    'Cette opération ({subject}) n’est pas encore prise en charge par le kit du Bestiaire.',
  notConfigurable: 'Cette intégration n’a pas de réglages ({subject}).',
  invalidInput: 'Valeur manquante ou invalide : {subject}.',
  noSite: 'Aucun site ni compte configuré pour {subject} : ajoutez-en un dans Réglages › Plug-ins.',
  unknownSite: 'Site ou compte inconnu : {subject}.',
  siteNotConfigured: 'Ce site n’est pas configuré : {subject}.',
  duplicateSite: 'Deux sites ont le même identifiant : {subject}.',
  invalidReference: 'Référence non reconnue : {subject}.',
  unrecognizedUrl: 'Cette adresse ne désigne ni un ticket ni une page : {subject}.',
  shortLink: 'Lien court de Confluence, illisible sans le navigateur : {subject}.',
  issueNotFound: 'Ticket introuvable ou invisible pour ce compte : {subject}.',
  pageNotFound: 'Page introuvable ou invisible pour ce compte : {subject}.',
  accountRequired: 'Cette opération demande un compte ({subject}).',
  unexpectedResponse: 'Réponse inattendue du serveur {subject}.',
  keyringUnavailable:
    'Le trousseau du système est indisponible : le jeton n’a pas pu être lu ni enregistré.',
  pullRequestNotFound: 'Pull request introuvable : {subject}.',
  missingScope: 'Le jeton n’a pas la portée nécessaire : {subject}.',
  ssoRequired: 'L’organisation exige d’autoriser le jeton pour son SSO ({subject}).',
  ownPullRequest: 'On ne peut pas approuver sa propre pull request.',
  deviceCodeExpired: 'Le code de connexion a expiré : recommencez.',
  authorizationDenied: 'Connexion refusée sur la page de GitHub.',
  deviceFlowDisabled: 'La connexion par code n’est pas activée pour cette application.',
  invalidUrl: 'Adresse invalide : {subject}.',
  blocked:
    'Adresse locale ou privée refusée ({subject}) : pour un serveur du réseau local, cochez « Réseau local » dans ses réglages.',
  /** Categories of `blocked` addresses (`parseBlockedAddresses` of @bestiaire/connectors). */
  blockedCategory: {
    loopback: 'cet ordinateur',
    private: 'réseau privé',
    'link-local': 'lien local ou métadonnées d’un hébergeur cloud',
    shared: 'plage partagée, souvent utilisée par les VPN et proxys d’entreprise',
    benchmark: 'plage de test, souvent utilisée par le DNS des proxys d’entreprise',
    'unique-local': 'réseau privé IPv6',
    reserved: 'adresse réservée',
  },
  blockedAddresses: 'adresse obtenue : {addresses}',
  tokenRejected: 'Identifiants refusés par {subject}.',
  forbidden: 'Accès refusé par {subject}.',
  notFound: 'Adresse ou ressource introuvable sur {subject}.',
  rateLimited: 'Limite de requêtes atteinte sur {subject} : réessayez dans un moment.',
  api: 'Le serveur {subject} a renvoyé une erreur.',
  failed: 'L’intégration a échoué.',
};

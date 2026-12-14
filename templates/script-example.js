/**
 * @title Get a user's manager chain
 * @summary Returns the managers above a user, nearest first. Handy for approvals and escalations.
 * @kind Script Include
 * @table sys_user
 * @areas ITSM, HRSD
 * @tags users, approvals
 * @usage Call new ManagerChain().get(userSysId) from a server script. Stops after 10 levels to avoid loops.
 */
var ManagerChain = Class.create();
ManagerChain.prototype = {
  initialize: function () {},

  get: function (userSysId) {
    var chain = [];
    var gr = new GlideRecord('sys_user');
    var current = userSysId;
    while (current && chain.length < 10) {
      if (!gr.get(current) || !gr.getValue('manager')) break;
      current = gr.getValue('manager');
      chain.push(current);
    }
    return chain;
  },

  type: 'ManagerChain'
};

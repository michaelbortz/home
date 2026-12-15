<?php

/**
 * Setzt das Einhorn von fbortz.de auf der Anmeldeseite ein.
 * Das Aussehen steht im Theme FbortzNextcloud (themes/FbortzNextcloud/styles.css, Region "Einhorn").
 */
class FbortzUnicornPlugin extends \RainLoop\Plugins\AbstractPlugin
{
	const
		NAME        = 'Fbortz Unicorn',
		AUTHOR      = 'fbortz.de',
		VERSION     = '1.2',
		RELEASE     = '2026-12-15',
		REQUIRED    = '2.36.0',
		CATEGORY    = 'General',
		LICENSE     = 'MIT',
		DESCRIPTION = 'Zeigt das Einhorn von fbortz.de statt des Titels in der Login-Box.';

	public function Init() : void
	{
		$this->addJs('unicorn.js');
	}
}
